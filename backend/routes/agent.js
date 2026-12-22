/* ==========================================================================
   backend/routes/agent.js
   Authenticated proxy with conversation memory
========================================================================== */

const express = require("express");
const supabase = require("../config/supabase");
const env = require("../config/env");
const { requireAuth } = require("../middleware/auth");
const { encrypt, decryptRow } = require("../utils/crypto");

const router = express.Router();

const AGENT_SERVICE_URL = (
    process.env.AGENT_SERVICE_URL ||
    env.AGENT_SERVICE_URL ||
    "http://localhost:8000"
).replace(/\/+$/, "");

const AGENT_SERVICE_TOKEN =
    process.env.AGENT_SERVICE_TOKEN ||
    env.AGENT_SERVICE_TOKEN;

const REQUEST_TIMEOUT_MS = 90000;

/* =====================================================
                 CHAT OWNERSHIP
===================================================== */

async function userOwnsChat(chatId, userId) {

    const { data, error } = await supabase
        .from("ai_chats")
        .select("id")
        .eq("id", chatId)
        .eq("user_id", userId)
        .maybeSingle();

    if (error) throw error;

    return !!data;
}

/* =====================================================
                 CONVERSATION MEMORY
===================================================== */

async function loadHistory(chatId, limit = 10) {

    const { data, error } = await supabase
        .from("ai_messages")
        .select("role, message, encrypted_payload, chat_id, created_at")
        .eq("chat_id", chatId)
        .order("created_at", { ascending: false })
        .limit(limit);

    if (error) throw error;

    return (data || [])
        .filter(row =>
            row.role === "user" ||
            row.role === "assistant"
        )
        .map(row => ({
            role: row.role,
            message: String(
                decryptRow(row, ["message"]).message || ""
            ).trim()
        }))
        .filter(row => row.message)
        .reverse();
}

/* =====================================================
                 SAVE CONVERSATION
===================================================== */

async function saveConversation(chatId, message, answer) {

    const { error } = await supabase
        .from("ai_messages")
        .insert([
            {
                chat_id: chatId,
                role: "user",
                encrypted_payload: encrypt({ message })
            },
            {
                chat_id: chatId,
                role: "assistant",
                encrypted_payload: encrypt({
                    message: answer
                })
            }
        ]);

    if (error) throw error;

    const { error: updateError } = await supabase
        .from("ai_chats")
        .update({
            updated_at: new Date().toISOString()
        })
        .eq("id", chatId);

    if (updateError) {
        console.warn(
            "[FinTack Agent] Chat timestamp update failed:",
            updateError.message
        );
    }
}

/* =====================================================
                 POST /api/agent/ask
===================================================== */

router.post("/ask", requireAuth, async (req, res) => {

    const message = String(req.body?.message || "").trim();
    const chatId = req.body?.chat_id || null;
    const userId = req.user?.id;

    if (!message) {
        return res.status(400).json({
            success: false,
            message: "Please enter a question."
        });
    }

    if (!userId) {
        return res.status(401).json({
            success: false,
            message: "Please log in again."
        });
    }

    if (!AGENT_SERVICE_TOKEN) {
        return res.status(503).json({
            success: false,
            message: "AI service is not configured."
        });
    }

    const controller = new AbortController();

    const timer = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS
    );

    try {

        let history = [];

        if (chatId) {

            const owns = await userOwnsChat(chatId, userId);

            if (!owns) {
                return res.status(403).json({
                    success: false,
                    message: "Invalid chat. Please start a new conversation."
                });
            }

            history = await loadHistory(chatId);
        }

        console.log(
            `[FinTack Agent] Loaded ${history.length} previous messages`
        );

        const response = await fetch(
            `${AGENT_SERVICE_URL}/agent/ask`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "X-Service-Token": AGENT_SERVICE_TOKEN,
                    "X-Agent-Service-Token": AGENT_SERVICE_TOKEN
                },

                body: JSON.stringify({
                    message,
                    user_id: userId,
                    history
                }),

                signal: controller.signal
            }
        );

        const payload = await response.json();

        if (!response.ok || !payload.answer) {
            throw new Error("Agent service returned an invalid response.");
        }

        let historySaved = false;

        if (chatId) {
            try {

                await saveConversation(
                    chatId,
                    message,
                    payload.answer
                );

                historySaved = true;

                console.log(
                    "[FinTack Agent] Conversation saved successfully"
                );

            } catch (storageError) {

                console.error(
                    "[FinTack Agent] Memory save failed:",
                    storageError.message
                );

            }
        }

        return res.json({
            success: true,
            answer: payload.answer,
            toolsUsed: payload.tools_used || [],
            chat_id: chatId,
            history_saved: historySaved
        });

    } catch (error) {

        console.error(
            "[FinTack Agent] Error:",
            error.message
        );

        const isTimeout = error.name === "AbortError";

        return res.status(isTimeout ? 504 : 500).json({
            success: false,
            message: isTimeout
                ? "The AI took too long to respond."
                : "Unable to process your AI request."
        });

    } finally {

        clearTimeout(timer);

    }

});

/* =====================================================
                 GET /api/agent/health
===================================================== */

router.get("/health", async (req, res) => {

    const controller = new AbortController();

    const timer = setTimeout(
        () => controller.abort(),
        8000
    );

    try {

        const response = await fetch(
            `${AGENT_SERVICE_URL}/health`,
            {
                signal: controller.signal
            }
        );

        if (!response.ok) {
            throw new Error("Agent unavailable");
        }

        const data = await response.json();

        return res.json({
            success: true,
            agent: data
        });

    } catch (error) {

        return res.status(503).json({
            success: false,
            message: "The agent service is not reachable."
        });

    } finally {

        clearTimeout(timer);

    }

});

module.exports = router;

/* ==========================================================================
   aiStorage.js
   Handles authenticated AI Chat Storage API
========================================================================== */

import { API_BASE_URL } from "../core/config.js";

const AI_API = `${API_BASE_URL}/ai`;

async function request(path, method = "GET", body = null) {

    const token = localStorage.getItem("token");

    if (!token) {
        return {
            success: false,
            message: "Please log in again."
        };
    }

    try {

        const response = await fetch(`${AI_API}${path}`, {
            method,
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            ...(body !== null
                ? { body: JSON.stringify(body) }
                : {})
        });

        const data = await response.json();

        if (!response.ok) {
            console.error("AI Storage Error:", response.status);

            return {
                success: false,
                message: data.message || "Chat storage failed."
            };
        }

        return data;

    } catch (error) {

        console.error("AI Storage Error:", error);

        return {
            success: false,
            message: "Unable to connect to chat storage."
        };

    }

}

const AIStorage = {

    async createChat(userId, title = "New Chat") {
        return request("/chats", "POST", { title });
    },

    async getChats(userId) {
        return request("/chats");
    },

    async getMessages(chatId) {
        return request(`/chats/${chatId}/messages`);
    },

    async saveMessage(chatId, role, message) {
        return request(
            `/chats/${chatId}/messages`,
            "POST",
            { role, message }
        );
    },

    async deleteChat(chatId) {
        return request(`/chats/${chatId}`, "DELETE");
    }

};

export default AIStorage;


"""
main.py
FastAPI wrapper around the FinTack AI agent.
Optimized for low-resource hosting using lazy loading.
"""

import hmac
import logging

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import config
import db

# ==========================================================
#                     CONFIGURATION
# ==========================================================

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("fintack-ai")

config.assert_config()

app = FastAPI(
    title="FinTack AI Agent Service",
    version="1.0.0",
)

logger.info("FinTack AI server initializing...")

# ==========================================================
#                         CORS
# ==========================================================

if config.ALLOWED_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.ALLOWED_ORIGINS,
        allow_credentials=False,
        allow_methods=["POST", "GET"],
        allow_headers=["*"],
    )

# ==========================================================
#                        SCHEMAS
# ==========================================================

class ChatTurn(BaseModel):
    role: str
    message: str = ""


class AskRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    user_id: str | None = None
    history: list[ChatTurn] = Field(default_factory=list)


class AskResponse(BaseModel):
    success: bool
    answer: str
    tools_used: list[str] = Field(default_factory=list)


# ==========================================================
#                     HEALTH CHECK
# ==========================================================

@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": config.GROQ_MODEL,
        "service": "fintack-ai-agent",
    }


# ==========================================================
#                     AI AGENT ROUTE
# ==========================================================

@app.post("/agent/ask", response_model=AskResponse)
async def ask(
    body: AskRequest,
    x_service_token: str = Header(default=""),
):
    # Verify the shared service token.
    if not hmac.compare_digest(
        x_service_token,
        config.AGENT_SERVICE_TOKEN,
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid service token.",
        )

    # Set the current user context.
    db.set_current_user(body.user_id)

    try:
        # Lazy loading:
        # Import the AI agent only when a request arrives.
        logger.info("Loading AI agent...")

        from agent import run_agent

        logger.info("AI agent loaded. Processing request...")

        result = await run_agent(
            body.message.strip(),
            [turn.model_dump() for turn in body.history],
        )

        logger.info("AI request completed successfully.")

        return AskResponse(
            success=True,
            answer=result["answer"],
            tools_used=result["tools_used"],
        )

    except Exception:
        logger.exception("Agent failed")

        raise HTTPException(
            status_code=500,
            detail=(
                "The AI assistant hit an internal error. "
                "Please try again."
            ),
        )

    finally:
        db.set_current_user(None)


# ==========================================================
#                     LOCAL SERVER
# ==========================================================

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=config.PORT,
        reload=False,
    )

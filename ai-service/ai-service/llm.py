"""
FinTack AI - LLM and embedding configuration.
"""

from functools import lru_cache

from langchain_groq import ChatGroq
from langchain_google_genai import GoogleGenerativeAIEmbeddings

import config


@lru_cache(maxsize=1)
def get_llm() -> ChatGroq:
    return ChatGroq(
        model=config.GROQ_MODEL,
        api_key=config.GROQ_API_KEY,
        temperature=config.GROQ_TEMPERATURE,
        max_tokens=1024,
        max_retries=2,
        timeout=60,
    )


@lru_cache(maxsize=1)
def get_embeddings() -> GoogleGenerativeAIEmbeddings:
    return GoogleGenerativeAIEmbeddings(
        model=config.EMBEDDING_MODEL,
        google_api_key=config.GEMINI_API_KEY,
    )

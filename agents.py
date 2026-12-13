
from langchain.agents import create_agent
from langchain_ollama import ChatOllama
from langchain_groq import ChatGroq
from langchain_openai import ChatOpenAI
from langchain_mistralai import ChatMistralAI
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from tools import web_search, scrape_url
import os
from dotenv import load_dotenv

load_dotenv()
#model setup
# Primary model - Fast free-tier Groq model without mid-generation cutoff
PRIMARY_MODEL_NAME = "qwen/qwen3.8-27b"
FALLBACK_GROQ_MODEL_NAME = "openai/gpt-oss-120b"
FALLBACK_OLLAMA_MODEL_NAME = "ministral-3:3b"

primary_llm = ChatGroq(
    model=PRIMARY_MODEL_NAME,
    temperature=0,
    max_tokens=4096,
    max_retries=2,
    timeout=60,
)

# Fallback 1 - High-capacity Groq model
fallback_groq_llm = ChatGroq(
    model=FALLBACK_GROQ_MODEL_NAME,
    temperature=0,
    max_tokens=4096,
    max_retries=2,
    timeout=60,
)

# Fallback 2 - Local Ollama model
fallback_ollama_llm = ChatOllama(
    model=FALLBACK_OLLAMA_MODEL_NAME,
    temperature=0
)

llm = primary_llm.with_fallbacks([
    fallback_groq_llm,
    fallback_ollama_llm,
])


def model_route_for_stage(stage: str) -> str:
    """Describe the configured model fallback order for an LLM-backed stage."""
    if stage not in {"search", "reader", "writer", "critic"}:
        raise ValueError(f"Unknown LLM stage: {stage}")
    return (
        f"Groq/{PRIMARY_MODEL_NAME} (primary) -> "
        f"Groq/{FALLBACK_GROQ_MODEL_NAME} (fallback) -> "
        f"Ollama/{FALLBACK_OLLAMA_MODEL_NAME} (fallback)"
    )


#1st agent
def search_agent():
    return create_agent(
        model=llm,
        tools=[web_search]
    )

#2nd agent
def reader_agent():
    return create_agent(
        model=llm,
        tools = [scrape_url]
    )



# writer chain
writer_prompt = ChatPromptTemplate.from_messages([
    ("system", "You are an expert research writer. Write clear, structured and insightful reports."),
    ("human", """Write a detailed research report on the topic below.

Topic: {topic}

Research Gathered:
{research}

Structure the report as:
- Introduction
- Key Findings (minimum 3 well-explained points)
- Conclusion
- Sources (list all URLs found in the research)

Be detailed, factual and professional."""),
])

writer_chain = writer_prompt | llm | StrOutputParser()



# critic chain
critic_prompt = ChatPromptTemplate.from_messages([
    ("system", "You are a sharp and constructive research critic. Be honest and specific."),
    ("human", """Review the research report below and evaluate it strictly.

Report:
{report}

Respond in this exact format:

Score: X/10

Strengths:
- ...
- ...

Areas to Improve:
- ...
- ...

One line verdict:
..."""),
])

critic_chain = critic_prompt | llm | StrOutputParser()

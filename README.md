# 🤖 Multi-Agent Research System

An AI-powered research automation system that uses multiple specialized agents to search, extract, analyze, and generate structured research reports on any given topic.

## ✨ Key Features

- 🔍 **Search Agent:** Finds relevant, recent, and reliable information using Tavily Search.
- 📄 **Reader Agent:** Extracts detailed information from selected web pages using web scraping.
- ✍️ **Writer Agent:** Generates well-structured research reports with key findings and conclusions.
- 🧐 **Critic Agent:** Evaluates generated reports, provides scores, identifies weaknesses, and suggests improvements.
- 🔄 **Automated Workflow:** Connects multiple AI agents into a sequential research pipeline.

## 🛠️ Tech Stack

- **Language:** Python
- **AI Framework:** LangChain, LangGraph
- **LLM Provider:** Groq
- **Web Search:** Tavily API
- **Web Scraping:** BeautifulSoup
- **Environment Management:** Python Dotenv

## ⚙️ How It Works

1. Enter a research topic.
2. The Search Agent gathers relevant web results.
3. The Reader Agent selects and scrapes useful sources.
4. The Writer Agent creates a detailed research report.
5. The Critic Agent reviews the report and provides feedback.

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/StarkShelby/Multi-Agent-System.git
cd Multi-Agent-System
```

### 2. Create a Virtual Environment

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install Dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables

Create a `.env` file in the project root:

```env
GROQ_API_KEY=your_groq_api_key
TAVILY_API_KEY=your_tavily_api_key
```

### 5. Run the Project

```bash
python pipeline.py
```

## 📌 Project Goal

To simplify the research process by combining multiple specialized AI agents into one automated workflow, reducing manual effort and improving the structure and quality of research reports.

---

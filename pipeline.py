import os
from agents import search_agent, reader_agent, writer_chain, critic_chain


def run_search_pipeline(topic: str) -> dict:
    state = {}
    #search agent working
    print("\n"+" ="*50)

    searchAgent = search_agent()
    search_result = searchAgent.invoke({
        "messages": [("user",f"find recent,reliable and detailed information about: {topic}")]
    })

    state['search_result'] = search_result['messages'][-1].content
    print("\n search result " ,state['search_result'])


    # Step 2 - Reader Agent
    print("\n" + "="*50)
    print("Step 2 - Reader agent is scraping top resources ...")
    print("="*50)

    reader_agent_instance = reader_agent()

    reader_result = reader_agent_instance.invoke({
        "messages": [("user",
        f"Based on the following search results about '{topic}', "
        f"pick the most relevant URL and scrape it for deeper content.\n\n"
        f"Search Results:\n{state['search_result'][:800]}"
        )]
    })
    state['reader_result'] = reader_result['messages'][-1].content
    print("\n scrapped content\n", state['reader_result'])


    #writer prompt
    print("\n" + "="*50)
    print("Step 3 - Writer is drafting report ...")
    print("="*50)
    
    research_combined = (
        f"SEARCH RESULTS : \n {state['search_result']} \n\n"
        f"DETAILED SCRAPED CONTENT : \n {state['reader_result']}"
    )

    state['report'] = writer_chain.invoke({
        "topic":topic,
        "research" : research_combined
    })

    print("\nFinal Report:\n",state['report'])

    #critic report
    print("\n" + "="*50)
    print("Step 4 - Critic is reviewing ...")
    print("="*50)

    state['feedback'] = critic_chain.invoke({
        "report":state['report']
    })
    print("\nFeedback report\n", state['feedback'])

    return state

if __name__ == "__main__":
    topic = input("\n Enter the topic to research on: ")
    run_search_pipeline(topic)

    

    






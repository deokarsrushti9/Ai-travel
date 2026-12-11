import argparse
import asyncio
import json
import os

from openai import AsyncOpenAI
from ragas.llms import llm_factory
from ragas.metrics.collections import ContextRecall


async def evaluate(source):
    client = AsyncOpenAI()
    scorer = ContextRecall(llm=llm_factory(os.environ["LLM_MODEL"], client=client))
    async with client:
        with open(source, encoding="utf-8") as samples:
            for line in samples:
                if not line.strip():
                    continue
                sample = json.loads(line)
                score = await scorer.ascore(
                    user_input=sample["user_input"], retrieved_contexts=sample["retrieved_contexts"],
                    reference=sample["reference"],
                )
                print(json.dumps({"id": sample["id"], "context_recall": score.value}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate curated Tripora retrieval traces using an LLM judge.")
    parser.add_argument("jsonl", help="JSONL containing id, user_input, retrieved_contexts and reference.")
    asyncio.run(evaluate(parser.parse_args().jsonl))

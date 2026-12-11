import asyncio
import hashlib
import json
import logging
import os

from langchain_openai import OpenAIEmbeddings
from qdrant_client import QdrantClient, models

COLLECTION = "destination_catalog"


class CatalogRetriever:
    def __init__(self):
        self._lock = asyncio.Lock()
        self._fingerprint = None
        self._index = None

    async def search(self, destination, lexical, catalog, embeddings):
        rows = [item for item in catalog if isinstance(item, dict) and item.get("slug")]
        if not rows:
            return lexical[:4]
        rows.sort(key=lambda row: row["slug"])
        digest = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
        async with self._lock:
            if digest != self._fingerprint:
                vectors = await embeddings.aembed_documents([
                    " ".join([row["name"], row["region"], row["description"], *row["attractions"], *row["nearby"]])
                    for row in rows
                ])
                index = QdrantClient(":memory:")
                index.create_collection(COLLECTION, vectors_config=models.VectorParams(
                    size=len(vectors[0]), distance=models.Distance.COSINE,
                ))
                index.upsert(COLLECTION, [
                    models.PointStruct(id=i, vector=vector, payload={"slug": rows[i]["slug"]})
                    for i, vector in enumerate(vectors)
                ])
                if self._index is not None:
                    self._index.close()
                self._index, self._fingerprint = index, digest
            vector = await embeddings.aembed_query(destination)
            dense = self._index.query_points(COLLECTION, query=vector, limit=min(len(rows), 6)).points
        by_slug = {row["slug"]: row for row in [*rows, *lexical]}
        scores = {}
        for slugs in ([row["slug"] for row in lexical], [result.payload["slug"] for result in dense]):
            for rank, slug in enumerate(slugs, start=1):
                scores[slug] = scores.get(slug, 0) + 1 / (10 + rank)
        return [by_slug[slug] for slug in sorted(scores, key=scores.get, reverse=True)[:4]]


retriever = CatalogRetriever()


async def retrieve_catalog(session, destination):
    async def retrieve(arguments):
        result = await session.call_tool("search_destinations", arguments)
        if result.isError or not result.structuredContent:
            return []
        return result.structuredContent.get("items", [])

    lexical = await retrieve({"query": destination})
    model = os.getenv("EMBEDDING_MODEL")
    if not model:
        return {"items": lexical[:4]}
    try:
        pages = await asyncio.gather(*(retrieve({"page": page}) for page in (1, 2, 3)))
        embeddings = OpenAIEmbeddings(
            model=model, base_url=os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1",
            request_timeout=8, max_retries=1,
        )
        async with asyncio.timeout(15):
            items = await retriever.search(destination, lexical, [item for page in pages for item in page], embeddings)
        return {"items": items}
    except Exception as error:
        logging.getLogger("uvicorn.error").warning("catalog vector retrieval fallback=%s", type(error).__name__)
        return {"items": lexical[:4]}

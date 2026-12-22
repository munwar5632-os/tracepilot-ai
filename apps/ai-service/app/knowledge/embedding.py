"""Local embedding and section-aware indexing."""

import hashlib
import math
import os
import re
import threading
import unicodedata
from typing import Protocol

MODEL = "sentence-transformers/all-MiniLM-L6-v2"
DIMENSIONS = 384


class EmbeddingProvider(Protocol):
    def encode(self, texts: list[str]) -> list[list[float]]: ...


def validate_vector(vector: list[float]) -> list[float]:
    if len(vector) != DIMENSIONS or not all(math.isfinite(v) for v in vector):
        raise ValueError("Invalid embedding dimensions or values")
    if not math.isclose(math.sqrt(sum(v * v for v in vector)), 1, abs_tol=0.01):
        raise ValueError("Embedding is not normalized")
    return vector


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text.replace("\r\n", "\n").replace("\r", "\n"))
    return "\n".join(line.rstrip() for line in text.split("\n")).strip()


def sections(text: str):
    hierarchy: list[tuple[int, str]] = []
    lines: list[str] = []
    fence = False
    for line in text.splitlines():
        if line.strip().startswith(("```", "~~~")):
            fence = not fence
        match = re.match(r"^(#{1,6})\s+(.+)$", line) if not fence else None
        if match:
            if lines and "\n".join(lines).strip():
                yield [h for _, h in hierarchy], "\n".join(lines).strip()
            level = len(match.group(1))
            hierarchy = [(n, h) for n, h in hierarchy if n < level]
            hierarchy.append((level, match.group(2)))
            lines = []
        else:
            lines.append(line)
    if lines and "\n".join(lines).strip():
        yield [h for _, h in hierarchy], "\n".join(lines).strip()


def chunk_document(text, tokenizer, max_length=256, target=200, overlap=35):
    if not 1 <= overlap < target or target > max_length:
        raise ValueError("Invalid chunk settings")
    output = []
    for headings, section in sections(normalize(text)):
        # Bound heading prefix while retaining the complete hierarchy in metadata.
        heading = " > ".join(headings)
        prefix_tokens = tokenizer(heading, add_special_tokens=False)["input_ids"][:48]
        prefix = tokenizer.decode(prefix_tokens, skip_special_tokens=True) + "\n" if heading else ""
        prefix_count = len(tokenizer(prefix, add_special_tokens=True)["input_ids"])
        budget = min(target, max_length) - prefix_count
        if budget <= overlap:
            raise ValueError("Heading leaves insufficient chunk capacity")
        offsets = tokenizer(section, add_special_tokens=False, return_offsets_mapping=True)[
            "offset_mapping"
        ]
        start = 0
        while start < len(offsets):
            end = min(start + budget, len(offsets))
            # Prefer a paragraph or sentence boundary in the final quarter of the window.
            if end < len(offsets):
                for cut in range(end, start + max(overlap + 1, budget * 3 // 4), -1):
                    gap = section[offsets[cut - 1][1] : offsets[cut][0]]
                    if "\n" in gap or section[offsets[cut - 1][1] - 1] in ".!?":
                        end = cut
                        break
            while end > start:
                # Use source character boundaries, including punctuation and whitespace.
                left = 0 if start == 0 else offsets[start][0]
                right = len(section) if end == len(offsets) else offsets[end][0]
                content = section[left:right].strip()
                count = len(tokenizer(prefix + content, add_special_tokens=True)["input_ids"])
                if count <= max_length:
                    break
                end -= 1
            if end <= start:
                raise ValueError("Unable to fit chunk")
            if content:
                output.append(
                    {
                        "index": len(output),
                        "heading": headings[-1] if headings else None,
                        "hierarchy": headings,
                        "text": content,
                        "input": prefix + content,
                        "tokenCount": count,
                        "checksum": hashlib.sha256((prefix + content).encode()).hexdigest(),
                    }
                )
            if end == len(offsets):
                break
            start = max(start + 1, end - overlap)
    if not output:
        raise ValueError("Document has no searchable text")
    return output


class SentenceTransformerProvider:
    def __init__(self, batch_size: int = 16):
        self.batch_size = batch_size
        self._model = None
        self._lock = threading.RLock()

    def model(self):
        with self._lock:
            if self._model is None:
                os.environ.setdefault("HF_HUB_OFFLINE", "1")
                os.environ.setdefault("OMP_NUM_THREADS", "2")
                import torch
                from sentence_transformers import SentenceTransformer

                torch.set_num_threads(2)

                self._model = SentenceTransformer(MODEL, device="cpu", local_files_only=True)
                if self._model.get_embedding_dimension() != DIMENSIONS:
                    self._model = None
                    raise ValueError("Unexpected model dimension")
            return self._model

    def encode(self, texts: list[str]) -> list[list[float]]:
        with self._lock:
            model = self.model()
            for text in texts:
                if len(model.tokenizer(text)["input_ids"]) > model.max_seq_length:
                    raise ValueError("Input exceeds model sequence limit")
            vectors = model.encode(
                texts,
                batch_size=self.batch_size,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            return [validate_vector(v.tolist()) for v in vectors]

    def index(self, text: str, target: int, overlap: int):
        with self._lock:
            model = self.model()
            chunks = chunk_document(text, model.tokenizer, model.max_seq_length, target, overlap)
            if len(chunks) > 512:
                raise ValueError("Document exceeds chunk limit")
            embeddings = self.encode([chunk.pop("input") for chunk in chunks])
            return [
                {**chunk, "embedding": vector}
                for chunk, vector in zip(chunks, embeddings, strict=True)
            ]

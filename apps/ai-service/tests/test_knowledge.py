import re

import pytest

from app.knowledge.embedding import chunk_document, normalize, validate_vector


class TestTokenizer:
    __test__ = False

    def __call__(self, text, add_special_tokens=True, return_offsets_mapping=False):
        offsets = [(m.start(), m.end()) for m in re.finditer(r"\S+", text)]
        if return_offsets_mapping:
            return {"offset_mapping": offsets}
        return {"input_ids": list(range(len(offsets) + (2 if add_special_tokens else 0)))}

    def decode(self, ids, skip_special_tokens=True):
        return " ".join("header" for _ in ids)


def test_short_and_heading():
    chunks = chunk_document("# Title\n## Diagnosis\nInspect PostgreSQL.", TestTokenizer())
    assert len(chunks) == 1
    assert chunks[0]["hierarchy"] == ["Title", "Diagnosis"]
    assert chunks[0]["text"] == "Inspect PostgreSQL."


def test_long_paragraphs_and_overlap():
    text = " ".join(f"word{i}" for i in range(470))
    chunks = chunk_document(text, TestTokenizer())
    assert len(chunks) >= 3
    assert all(0 < chunk["tokenCount"] <= 256 for chunk in chunks)
    assert chunks[0]["text"].split()[-35:] == chunks[1]["text"].split()[:35]
    assert set(text.split()) == {word for chunk in chunks for word in chunk["text"].split()}
    assert chunks == chunk_document(text, TestTokenizer())


def test_code_blocks_and_unicode():
    text = "# Diagnosis\n\n```sh\n# this is code\nTest command\n```\nCafe\u0301"
    chunks = chunk_document(text, TestTokenizer())
    assert chunks[0]["heading"] == "Diagnosis"
    assert "# this is code" in chunks[0]["text"]
    assert "Café" in normalize(chunks[0]["text"])


def test_repeated_sections_and_limits():
    chunks = chunk_document("# Same\none\n# Same\ntwo", TestTokenizer())
    assert [c["index"] for c in chunks] == [0, 1]
    assert chunks[0]["checksum"] != chunks[1]["checksum"]
    with pytest.raises(ValueError):
        chunk_document("   ", TestTokenizer())
    with pytest.raises(ValueError):
        chunk_document("test", TestTokenizer(), target=35, overlap=35)


def test_embedding_validation():
    assert len(validate_vector([1.0] + [0.0] * 383)) == 384
    for vector in [[0.0] * 384, [1.0], [float("nan")] * 384]:
        with pytest.raises(ValueError):
            validate_vector(vector)

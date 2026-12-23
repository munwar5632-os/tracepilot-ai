# 17 — LangGraph Workflows (Bounded State Machines)

## What It Is

**LangGraph** lets you model an AI workflow as an explicit **directed state graph** with typed state (`TypedDict`), pure nodes (functions), and conditional edges—giving you deterministic loops, retries, and safety limits instead of an unpredictable "autonomous agent".

---

## Why Bounded LangGraph Instead of an Open-Ended ReAct Loop?

On a 4B local model (`qwen3:4b`), giving the LLM unrestricted tool-calling loops leads to infinite retries, malformed JSON, VRAM exhaustion, and fabricated claims. TracePilot uses **`DEFAULT_RECURSION_LIMIT = 16`**, **`max_retries = 1`**, and deterministic node routing!

---

## Lifecycle #7 — Running an AI Investigation

```mermaid
flowchart TD
  START((START)) --> VE["validate_evidence"]
  VE -->|error| END((END))
  VE -->|ok| LK["load_knowledge_snapshot"]
  LK --> MCP["enrich_with_mcp (read-only)"]
  MCP --> PC["prepare_context (budget & delimiters)"]
  PC --> LLM["analyze_with_llm (OllamaProvider)"]
  LLM -->|error| END
  LLM -->|ok| VO["validate_output (Pydantic schema)"]
  VO -->|invalid + retries left| PR["prepare_retry"]
  VO -->|valid| VC["verify_citations (E-* & K-*)"]
  VC -->|bad citation + retries left| PR
  VC -->|ok| FIN["finalize_response"]
  PR --> LLM
  FIN --> END
```

---

## Actual Code Excerpt: Compiling the Investigation Graph

From [apps/ai-service/app/graph/workflow.py](file:///D:/TracePilot%20AI/apps/ai-service/app/graph/workflow.py#L61-L115):

```python
def build_investigation_graph(
    provider: LLMProvider,
    mcp_client: TracePilotMcpClient | None = None,
):
    """Build and compile the bounded LangGraph incident investigation workflow."""
    graph = StateGraph(InvestigationGraphState)

    graph.add_node("validate_evidence", validate_evidence_node)
    graph.add_node("load_knowledge_snapshot", load_knowledge_snapshot_node)
    graph.add_node("enrich_with_mcp", make_enrich_with_mcp_node(mcp_client))
    graph.add_node("prepare_context", prepare_context_node)
    graph.add_node("analyze_with_llm", make_analyze_with_llm_node(provider))
    graph.add_node("validate_output", validate_output_node)
    graph.add_node("verify_citations", verify_citations_node)
    graph.add_node("prepare_retry", prepare_retry_node)
    graph.add_node("finalize_response", finalize_response_node)

    graph.add_edge(START, "validate_evidence")
    graph.add_conditional_edges(
        "validate_evidence",
        _route_after_evidence,
        {"load_knowledge_snapshot": "load_knowledge_snapshot", "end": END},
    )
    graph.add_edge("load_knowledge_snapshot", "enrich_with_mcp")
    graph.add_edge("enrich_with_mcp", "prepare_context")
    graph.add_edge("prepare_context", "analyze_with_llm")
```

**Explanation:** Notice how **readable and testable** every single step is! Each node receives the typed `InvestigationGraphState` dict and returns only the fields it updates. If `validate_output` fails (malformed JSON) or `verify_citations` catches a fabricated `E-999` ID, the graph routes to `prepare_retry` **at most once** (`_can_retry` checks `retries < max_retries`), feeding the exact validation error back to the LLM to self-correct.

---

## Dependency Injection for Fast Deterministic Tests

`build_investigation_graph(provider, mcp_client)` accepts *any* `LLMProvider` and optional `TracePilotMcpClient`. That lets `apps/ai-service/tests/test_graph.py` verify every branch (happy path, invalid JSON retry, bad citation rejection, MCP failure fallback) in milliseconds with zero Ollama calls.

---

## Common Mistakes

1. **Unbounded retry loops:** Always cap both per-node retries (`max_retries = 1`) and graph-wide steps (`recursion_limit = 16`).
2. **Swallowing validation errors silently** instead of feeding structured feedback into `prepare_retry`.
3. **Mutating global variables inside nodes:** Keep nodes focused on transforming `state`.

---

## Practical Exercises

1. Run `npm run test:ai` and inspect `apps/ai-service/tests/test_graph.py`.
2. Read `verify_citations_node` inside `apps/ai-service/app/graph/nodes.py` and trace what happens when the LLM returns a non-existent `K-99` citation.
3. Compare `WORKFLOW_VERSION = "lg-v1.1.0"` in `workflow.py` with `ASSISTANT_WORKFLOW_VERSION = "lg-chat-v1.1.0"` in `assistant_workflow.py`.

---

## Interview Questions & Answers

- **Beginner:** *What is the difference between a linear chain and a LangGraph state graph?*  
  **Answer:** A linear chain always runs A → B → C. A state graph supports conditional branching and bounded cycles (like validate → retry → re-validate).
- **Intermediate:** *How do you keep a LangGraph agent from looping forever?*  
  **Answer:** Combine explicit retry counters inside graph state (`retries < max_retries`) with LangGraph's hard `recursion_limit`.
- **Advanced:** *Why execute `enrich_with_mcp` deterministically before `analyze_with_llm` instead of letting `qwen3:4b` decide tool calls freely?*  
  **Answer:** Deterministic tool selection guarantees predictable latency, strict call budgets, zero prompt-injected tool arguments, and reliable behavior even with small 4B models.

export type KnowledgeStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'ARCHIVED';
export type KnowledgeSearchMode = 'semantic' | 'keyword' | 'hybrid';
export interface KnowledgeCandidate {
  chunkId: string;
  documentId: string;
  versionId: string;
  title: string;
  heading: string | null;
  text: string;
  metadata: unknown;
  score: number;
}
export interface KnowledgeMatch extends KnowledgeCandidate {
  rank: number;
  semanticSimilarity: number | null;
  keywordScore: number | null;
  semanticRank?: number | null;
  keywordRank?: number | null;
  rrfScore?: number;
}
export interface KnowledgeSearchResponse {
  query: string;
  mode: KnowledgeSearchMode;
  items: KnowledgeMatch[];
  semanticCandidates: number;
  keywordCandidates: number;
  durationMs: number;
}

export interface RunbookSource {
  id: string;
  documentId: string;
  versionId: string;
  chunkId: string;
  title: string;
  heading: string | null;
  text: string;
}

export interface InvestigationKnowledge {
  status: 'RETRIEVED' | 'NO_MATCH' | 'UNAVAILABLE';
  sources: RunbookSource[];
}

export { authorListed, authorsMatch, catalogTitle, cleanIsbn, normalizeAuthor, normalizeTitle, titlesMatch, tokenOverlap } from './text'
export { buildLands, isPlaceholderPhrase, landLinks, moodLandOf, placeUnread, visiblePaths } from './map'
export type { LandLink, LinkBook, MapBookInput, MapLand, MapMember, MapTag } from './map'
export {
  coerceCandidate,
  coerceParsedBook,
  EMBEDDING_AXES,
  SHELVES,
  TAG_AXES,
} from './types'
export type {
  BatchSummary,
  BookCandidate,
  EmbeddingAxis,
  ImportRowResult,
  LibrarySummary,
  ParsedBook,
  RowStatus,
  Shelf,
  TagAxis,
  TagPhrase,
  TagSets,
} from './types'
export {
  BRIDGE_AXES,
  BRIDGE_STATUSES,
  bridgeDifference,
  checkExplanation,
  commonnessWeight,
  cosine,
  countWords,
  DEFAULT_SURPRISE,
  MAX_EXPLANATION_WORDS,
  phraseOverlap,
  rankCandidates,
  scoreCandidate,
  templateExplanation,
  usableTags,
} from './bridge'
export type {
  BridgeBook,
  BridgeConnection,
  BridgeEnd,
  BridgeStatus,
  BridgeTag,
  BridgeVectors,
  BridgeView,
  ExplanationCheck,
  PhraseWeight,
  RankedCandidate,
} from './bridge'

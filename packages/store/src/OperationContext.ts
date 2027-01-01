export interface OperationContext {
  operationId?: string;
  correlationId?: string;
  source: 'user' | 'api' | 'ai' | 'automation' | 'remote' | 'system';
  actorId?: string;
  expectedRevision?: string;
  metadata?: Record<string, unknown>;
}

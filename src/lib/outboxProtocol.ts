import type { OutboxRecord, OutboxResolution, OutboxResponse } from './outbox/types.js';

/**
 * @description Identifies an outbox protocol or lifecycle failure by code.
 * Storage failures retain their original PersistError rather than being wrapped.
 * @example
 * ```ts
 * try {
 *   await outbox.enqueue({ id: 'invoice:42:submit', operation });
 * } catch (error) {
 *   if (error instanceof OutboxError && error.code === 'NOT_READY') {
 *     await outbox.rehydrate();
 *   } else {
 *     throw error;
 *   }
 * }
 * ```
 */
export class OutboxError extends Error {
  /**
   * @description Creates a coded outbox failure with a message and optional error cause.
   * @param {'CONFLICT' | 'DISPOSED' | 'INVALID_RECORD' | 'DUPLICATE_ID' | 'NOT_READY' | 'OFFLINE' | 'INVALID_RESPONSE'} code - Protocol or lifecycle failure category.
   * @param {string} message - Human-readable explanation of the failure.
   * @param {ErrorOptions} [options] - Standard error options, including an underlying cause.
   * @example
   * ```ts
   * const error = new OutboxError(
   *   'INVALID_RESPONSE',
   *   'Transport returned an acknowledgement for a different operation',
   *   { cause: response },
   * );
   * ```
   */
  constructor(
    /** Stable category for distinguishing protocol and lifecycle failures. */
    readonly code: 'INVALID_RECORD' | 'DUPLICATE_ID' | 'NOT_READY' | 'DISPOSED' |
      'OFFLINE' | 'INVALID_RESPONSE' | 'CONFLICT',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'OutboxError';
  }
}

/**
 * @description Validates the record envelope and decodes a detached operation.
 * The accepted operation is cloned again so decoder-owned values cannot mutate the queue.
 * @param {unknown} value - Candidate record envelope.
 * @param {(value: unknown) => Operation | null} decode - Operation decoder; null rejects the record.
 * @returns {OutboxRecord<Operation>} Validated record with a detached operation.
 * - id `string` - The validated non-empty operation identifier.
 * - operation `Operation` - The decoded and independently cloned operation.
 * @example
 * ```ts
 * const record = parseOutboxRecord({ id: 'one', operation: 1 }, value =>
 *   typeof value === 'number' ? value : null);
 * ```
 */
export function parseOutboxRecord<Operation>(
  value: unknown,
  decode: (value: unknown) => Operation | null,
): OutboxRecord<Operation> {
  if (
    typeof value !== 'object' || value === null ||
    !('id' in value) || typeof value.id !== 'string' || value.id.trim().length === 0 ||
    !('operation' in value)
  ) {
    throw new OutboxError('INVALID_RECORD', 'Outbox records require an ID and operation');
  }
  const operation = decode(structuredClone(value.operation));
  if (operation === null) {
    throw new OutboxError('INVALID_RECORD', 'Outbox operation failed decoding');
  }
  return { id: value.id, operation: structuredClone(operation) };
}

/**
 * @description Rejects a malformed delivery response or a response for a different record.
 * @param {OutboxResponse<Conflict> | undefined} response - Transport response.
 * @param {'ack' | 'conflict'} response.status - Delivery acknowledgement or conflict.
 * @param {string} response.id - Identifier acknowledged by the transport.
 * @param {Conflict} response.conflict - Conflict details required for conflict responses.
 * @param {string} id - Expected operation ID.
 * @example
 * ```ts
 * assertOutboxResponse({ status: 'ack', id: 'one' }, 'one');
 * ```
 */
export function assertOutboxResponse<Conflict>(
  response: OutboxResponse<Conflict> | undefined,
  id: string,
): asserts response is OutboxResponse<Conflict> {
  if (
    typeof response !== 'object' || response === null || response.id !== id ||
    (response.status !== 'ack' && response.status !== 'conflict') ||
    (response.status === 'conflict' && !('conflict' in response))
  ) {
    throw new OutboxError('INVALID_RESPONSE', 'Transport must acknowledge the exact operation ID');
  }
}

/**
 * @description Interprets a conflict resolution without mutating the queue.
 * Retaining the record throws CONFLICT; discard returns undefined; replacement validates the new record.
 * @param {OutboxResolution<Operation>} resolution - Resolver's explicit delivery decision.
 * @param {'keep' | 'discard' | 'replace'} resolution.action - Decision applied to the conflicted record.
 * @param {OutboxRecord<Operation>} resolution.record - Candidate replacement when the decision is replace.
 * @param {string} resolution.record.id - New operation identifier.
 * @param {Operation} resolution.record.operation - Replacement payload.
 * @param {Extract<OutboxResponse, { status: 'conflict' }>} response - Conflict response attached to a CONFLICT error.
 * @param {'conflict'} response.status - Conflict status confirmed by the transport.
 * @param {string} response.id - Identifier of the conflicting operation.
 * @param {unknown} response.conflict - Details retained as the error cause when keeping the record.
 * @param {(value: unknown) => OutboxRecord<Operation>} parseRecord - Validates a replacement record.
 * @returns {OutboxRecord<Operation> | undefined} Replacement record, or undefined for discard.
 * - id `string` - The validated replacement identifier.
 * - operation `Operation` - The decoded replacement payload.
 * @example
 * ```ts
 * const replacement = resolveOutboxConflict(
 *   { action: 'discard' }, { status: 'conflict', id: 'one', conflict: null }, parseRecord);
 * ```
 */
export function resolveOutboxConflict<Operation>(
  resolution: OutboxResolution<Operation>,
  response: Extract<OutboxResponse, { status: 'conflict' }>,
  parseRecord: (value: unknown) => OutboxRecord<Operation>,
): OutboxRecord<Operation> | undefined {
  if (resolution?.action === 'keep') {
    throw new OutboxError('CONFLICT', 'Outbox conflict requires explicit resolution', { cause: response.conflict });
  }
  if (resolution?.action === 'replace') {
    return parseRecord(resolution.record);
  }
  if (resolution?.action !== 'discard') {
    throw new OutboxError('INVALID_RESPONSE', 'Invalid outbox conflict resolution');
  }
  return undefined;
}

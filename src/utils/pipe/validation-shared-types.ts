import type { PipeMetadataCapabilities, PipeMiddlewareMetadata, PipeRelationshipKey } from './metadata-types.js';

/** An ordered, read-only sequence of middleware metadata entries for a pipe. */
export type PipeMetadataChain = readonly PipeMiddlewareMetadata[];

/** Extracts a middleware identifier type. */
export type PipeMetadataId<Metadata extends PipeMiddlewareMetadata> = Metadata['id'];

export type PipeMetadataIds<Chain extends PipeMetadataChain> = PipeMetadataId<Chain[number]>;

/** Ignores unrestricted string relationships that cannot prove a known ordering edge. */
export type PipeRelationshipIds<
  Metadata extends PipeMiddlewareMetadata,
  Key extends PipeRelationshipKey,
> = Extract<Metadata[Key], readonly string[]> extends infer Relationships extends readonly string[]
  ? string extends Relationships[number]
    ? never
    : Relationships[number]
  : never;

/** Extracts capability IDs from a middleware's additions or requirements. */
export type PipeCapabilityIds<
  Metadata extends PipeMiddlewareMetadata,
  Key extends 'adds' | 'requires',
> = PipeMetadataCapabilities<Metadata, Key>[number]['id'];

type PipeMetadataWithIdFromUnion<
  Metadata extends PipeMiddlewareMetadata,
  Id extends string,
> = Metadata extends PipeMiddlewareMetadata
  ? Metadata['id'] extends Id
    ? Metadata
    : never
  : never;

export type PipeMetadataWithId<
  Chain extends PipeMetadataChain,
  Id extends string,
> = PipeMetadataWithIdFromUnion<Chain[number], Id>;

export const FIELD_TYPES = [
  'email',
  'phone',
  'ssn',
  'tax_id',
  'drivers_license',
  'card_number',
  'routing_or_account',
  'passport',
  'dob',
  'full_name',
  'password',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const MATCH_KINDS = [
  'plaintext',
  'url_encoded',
  'base64',
  'sha256_hex',
  'sha256_b64',
  'sha1_hex',
  'sha1_b64',
  'md5_hex',
  'md5_b64',
] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

export type Transport =
  | 'fetch'
  | 'xhr'
  | 'beacon'
  | 'image'
  | 'script'
  | 'iframe'
  | 'websocket'
  | 'webrequest'
  | 'request'
  | 'title'
  | 'url';

/**
 * The only shape that is ever persisted, exported or shown. It carries no raw input,
 * no raw hash and no request body: evidenceDigest is a salted digest whose salt
 * lives only in page memory and is discarded on navigation.
 */
export interface Finding {
  id: string;
  timestamp: number;
  pageOrigin: string;
  targetHost: string;
  vendorName?: string;
  fieldType: FieldType;
  matchKind: MatchKind;
  transport: Transport;
  blocked: boolean;
  evidenceDigest: string;
}

export interface Hit {
  fieldType: FieldType;
  matchKind: MatchKind;
  evidenceDigest: string;
}

export interface Inspection {
  targetHost: string;
  thirdParty: boolean;
  vendorName?: string;
  hits: Hit[];
  truncated: boolean;
}

export interface RequestLike {
  url: string;
  body?: unknown;
}

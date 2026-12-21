# @beforesubmit/core

The detection engine behind beforesubmit. Pure TypeScript, synchronous, one dependency (`tldts`).

```ts
import { LeakDetector, classifyField } from '@beforesubmit/core';

const d = new LeakDetector();
d.setField(inputEl, classifyField({ name: 'ssn' }), '900-01-0001');
const r = d.inspect(location.href, { url: 'https://ads.example/px', body: payload });
// r.thirdParty, r.vendorName, r.hits: [{ fieldType: 'ssn', matchKind: 'sha256_hex', evidenceDigest }]
```

- Field classifier from attributes and labels, with Luhn and SSN format fallbacks
- Variant index: raw, trimmed, lowercased, digits only, E.164, URL-encoded, Base64, SHA-256/SHA-1/MD5 (hex and Base64)
- Payload inspector: URLs, nested JSON, form bodies, `FormData`, `URLSearchParams`, Base64-wrapped payloads, binary bodies, 512 KB cap
- eTLD+1 first-party check and a vendor label map
- Findings never contain typed values or unsalted hashes

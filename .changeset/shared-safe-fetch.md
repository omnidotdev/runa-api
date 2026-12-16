---
"@omnidotdev/runa-api": patch
---

Webhook endpoints that redirect are no longer followed, so register the final URL. Link previews and webhooks now connect only to the address that passed the safety check, and an oversized favicon is skipped instead of shown cut off.

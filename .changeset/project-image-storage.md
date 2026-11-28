---
"@omnidotdev/runa-api": patch
---

Project avatars and board backgrounds now count toward the workspace storage limit, alongside task attachments. Uploading a new avatar or background replaces any earlier upload for the same project that was never saved onto it (that file is deleted and no longer counted), so repeated uploads can no longer grow storage without limit or leave files behind. Replacing or removing a saved image frees its storage, and deleting a project removes every image stored for it. Images uploaded before this change are not counted until they are replaced

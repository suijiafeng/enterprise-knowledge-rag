-- Existing rows and clients without a request key keep their original behavior.
ALTER TABLE document ADD COLUMN creation_request_id uuid;
CREATE UNIQUE INDEX document_creation_request ON document (kb_id, created_by, creation_request_id)
  WHERE creation_request_id IS NOT NULL;

ALTER TABLE content_version ADD COLUMN creation_request_id uuid, ADD COLUMN publication_request_id uuid;
CREATE UNIQUE INDEX version_creation_request ON content_version (document_id, created_by, creation_request_id)
  WHERE creation_request_id IS NOT NULL;

-- A version already has at most one upload and one publication.
ALTER TABLE content_blob ADD COLUMN upload_request_id uuid;

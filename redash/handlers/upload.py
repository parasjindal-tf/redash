import datetime
import hashlib
import logging

from flask import request
from flask_restful import abort

from redash import models
from redash.handlers.base import BaseResource, get_object_or_404
from redash.permissions import require_access, not_view_only
from redash.query_runner.csv_upload import MAX_CSV_SIZE, parse_csv
from redash.serializers import serialize_query_result
from redash.utils import gen_query_hash

logger = logging.getLogger(__name__)


def decode_file_content(raw_bytes):
    for encoding in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            return raw_bytes.decode(encoding)
        except (UnicodeDecodeError, ValueError):
            continue
    raise ValueError("Unable to decode file content")


class CsvUploadResource(BaseResource):
    def post(self, data_source_id):
        data_source = get_object_or_404(
            models.DataSource.get_by_id_and_org, data_source_id, self.current_org
        )
        require_access(data_source, self.current_user, not_view_only)

        if data_source.type != "csv_upload":
            abort(400, message="This data source does not support file uploads.")

        if "file" not in request.files:
            abort(400, message="No file provided.")

        uploaded_file = request.files["file"]
        if not uploaded_file.filename:
            abort(400, message="No file selected.")

        raw_bytes = uploaded_file.read()
        if len(raw_bytes) > MAX_CSV_SIZE:
            abort(400, message="File too large. Maximum size is 50MB.")

        try:
            content = decode_file_content(raw_bytes)
        except ValueError:
            abort(400, message="Unable to decode file. Please use UTF-8 or Latin-1 encoding.")

        try:
            data = parse_csv(content)
        except Exception as e:
            abort(400, message="Failed to parse CSV/TSV: {}".format(str(e)))

        filename = uploaded_file.filename
        query_hash = gen_query_hash(filename)

        query_result = models.QueryResult.store_result(
            org=self.current_org.id,
            data_source=data_source,
            query_hash=query_hash,
            query=filename,
            data=data,
            run_time=0,
            retrieved_at=datetime.datetime.utcnow(),
        )
        models.db.session.flush()

        query_id = request.form.get("query_id")
        if query_id:
            query = models.Query.get_by_id_and_org(int(query_id), self.current_org)
            if query and query.data_source_id == data_source.id:
                query.query_text = filename
                query.latest_query_data = query_result
                models.db.session.add(query)

        models.db.session.commit()

        self.record_event({
            "action": "upload_csv",
            "object_id": data_source.id,
            "object_type": "datasource",
        })

        return {
            "query_result": serialize_query_result(query_result, False),
        }

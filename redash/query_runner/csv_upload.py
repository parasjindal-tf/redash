import csv
import io
import logging

from redash.query_runner import (
    TYPE_STRING,
    BaseQueryRunner,
    guess_type_from_string,
    register,
)

logger = logging.getLogger(__name__)

MAX_CSV_SIZE = 50 * 1024 * 1024  # 50MB


def detect_delimiter(text):
    try:
        dialect = csv.Sniffer().sniff(text[:8192])
        return dialect.delimiter
    except csv.Error:
        return "\t" if "\t" in text else ","


def parse_csv(content):
    delimiter = detect_delimiter(content)
    reader = csv.DictReader(io.StringIO(content), delimiter=delimiter)

    if not reader.fieldnames:
        raise ValueError("CSV file has no headers")

    columns = [{"name": name, "friendly_name": name, "type": None} for name in reader.fieldnames]

    rows = []
    for row in reader:
        for i, col in enumerate(columns):
            value = row.get(col["name"])
            if value == "":
                row[col["name"]] = None
                continue
            inferred = guess_type_from_string(value)
            if col["type"] is None:
                col["type"] = inferred
            elif col["type"] != inferred:
                col["type"] = TYPE_STRING
        rows.append(row)

    for col in columns:
        if col["type"] is None:
            col["type"] = TYPE_STRING

    return {"columns": columns, "rows": rows}


class CsvUpload(BaseQueryRunner):
    should_annotate_query = False

    @classmethod
    def name(cls):
        return "CSV/TSV Upload"

    @classmethod
    def type(cls):
        return "csv_upload"

    @classmethod
    def configuration_schema(cls):
        return {"type": "object", "properties": {}}

    def test_connection(self):
        pass

    def get_schema(self, get_stats=False):
        return []

    def run_query(self, query, user):
        try:
            data = parse_csv(query)
            return data, None
        except Exception as e:
            return None, str(e)


register(CsvUpload)

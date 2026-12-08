import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import desk
import discover
import server
from office_tasks import ProcessResult, TaskRunner


class DiscoverTests(unittest.TestCase):
    def test_category_tagging_and_name_location_deduplication(self):
        elements = [
            {
                "type": "node",
                "lat": 31.52,
                "lon": 74.35,
                "tags": {
                    "name": "  Cedar Clinic ",
                    "website": "cedar.example",
                    "addr:street": "Main Road",
                    "phone": "555-0100",
                },
            },
            {
                "type": "node",
                "lat": 31.52,
                "lon": 74.35,
                "tags": {
                    "name": "cedar clinic",
                    "addr:street": "Main Road",
                    "contact:phone": "555-0100",
                },
            },
            {
                "type": "node",
                "lat": 31.53,
                "lon": 74.36,
                "tags": {"name": "Cedar Clinic", "addr:street": "Other Road"},
            },
            {"type": "node", "lat": 31.5, "lon": 74.3, "tags": {"amenity": "clinic"}},
        ]

        leads = discover.extract_leads(
            elements, category="clinic", city="Lahore", discovered_on="2026-12-07"
        )

        self.assertEqual(len(leads), 2)
        self.assertEqual(leads[0]["category"], "clinic")
        self.assertEqual(leads[0]["website"], "https://cedar.example")
        self.assertEqual(leads[0]["source"], "OpenStreetMap")
        self.assertEqual(leads[0]["date"], "2026-12-07")

    def test_overpass_429_is_retried(self):
        class Response:
            def __init__(self, status_code, payload=None):
                self.status_code = status_code
                self.headers = {"Retry-After": "3"}
                self.payload = payload

            def json(self):
                return self.payload

        with (
            patch.object(discover.requests, "post", side_effect=[
                Response(429),
                Response(200, {"elements": []}),
            ]) as post,
            patch.object(discover.time, "sleep") as sleep,
        ):
            result = discover.fetch_category("clinic", "Lahore", "amenity", "clinic")

        self.assertEqual(result, {"elements": []})
        self.assertEqual(post.call_count, 2)
        sleep.assert_called_once_with(3.0)

    def test_category_filter_queries_the_clinic_group_and_uses_requested_city(self):
        with (
            patch.object(discover, "fetch_category", return_value={"elements": []}) as fetch,
            patch.object(discover.time, "sleep"),
            tempfile.TemporaryDirectory() as temporary,
        ):
            discover.discover("Karachi", Path(temporary) / "leads.json", category="clinic")

        self.assertEqual(
            [call.args[0] for call in fetch.call_args_list],
            ["clinic", "doctors", "dentist"],
        )
        self.assertTrue(all(call.args[1] == "Karachi" for call in fetch.call_args_list))

    def test_discovery_deduplicates_all_files_sqlite_and_persistent_index(self):
        elements = [
            {"type": "node", "id": 11, "lat": 31.52, "lon": 74.35, "tags": {
                "name": "Old Match", "website": "https://www.old-match.pk/",
                "amenity": "restaurant",
            }},
            {"type": "node", "id": 12, "lat": 31.53, "lon": 74.36, "tags": {
                "name": "Database Match", "phone": "0300 123 4567",
                "amenity": "restaurant",
            }},
            {"type": "node", "id": 13, "lat": 31.54, "lon": 74.37, "tags": {
                "name": "New Cafe", "amenity": "restaurant",
            }},
        ]
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            output = root / "leads_all_lahore.json"
            (root / "leads_restaurant_lahore.json").write_text(json.dumps([{
                "name": "Old Match", "city": "Lahore", "location": "Gulberg",
                "website": "https://old-match.pk",
            }]), encoding="utf-8")
            database_path = root / "prospects.sqlite3"
            server.initialize_database(database_path)
            with server.connect_database(database_path) as connection, connection:
                connection.execute(
                    "INSERT INTO prospects (name, category, city, phone, email, website_url, "
                    "has_website, lead_score, status, review_count, is_demo, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, '', '', 0, 50, 'new', 0, 0, 'now', 'now')",
                    ("Database Match", "Restaurant", "Lahore", "+923001234567"),
                )

            with patch.object(discover, "fetch_category", return_value={"elements": elements}):
                first = discover.discover(
                    "Lahore", output, category="restaurant", area="Gulberg",
                    database_path=database_path,
                )
                second = discover.discover(
                    "Lahore", output, category="restaurant", area="Gulberg",
                    database_path=database_path,
                )

            saved = json.loads(output.read_text(encoding="utf-8"))
            index = json.loads((root / discover.SEEN_INDEX_FILE).read_text(encoding="utf-8"))
        self.assertEqual([lead["name"] for lead in first], ["New Cafe"])
        self.assertEqual(second, [])
        self.assertEqual([lead["name"] for lead in saved], ["New Cafe"])
        self.assertEqual(saved[0]["issue"], "No website found")
        self.assertEqual(saved[0]["service_opportunity"], "New website")
        self.assertIn("lahore::gulberg", index["searched_areas"])

    def test_leads_api_merges_new_file_without_dropping_existing_data(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            original = [{
                "name": "Cedar Clinic",
                "city": "Lahore",
                "address": "Main Road",
                "email": "hello@cedar.example",
                "all_emails": ["hello@cedar.example"],
                "website": "https://cedar.example",
            }]
            (root / "leads_restaurant_lahore.json").write_text(
                json.dumps(original), encoding="utf-8"
            )
            (root / "leads_all_lahore.json").write_text(
                json.dumps([{
                    "name": "Cedar Clinic",
                    "category": "clinic",
                    "city": "Lahore",
                    "location": "Main Road",
                    "address": "Main Road",
                    "website": "https://cedar.example",
                    "phone": "555-0100",
                    "source": "OpenStreetMap",
                    "date": "2026-12-07",
                }]),
                encoding="utf-8",
            )

            leads = desk.all_leads(root)
            original_after = json.loads(
                (root / "leads_restaurant_lahore.json").read_text(encoding="utf-8")
            )

        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]["category"], "clinic")
        self.assertEqual(leads[0]["email"], "")
        self.assertEqual(leads[0]["email_status"], "not_found")
        self.assertEqual(leads[0]["source"], "OpenStreetMap")
        self.assertEqual(original_after, original)


class DiscoverTaskTests(unittest.TestCase):
    def test_discover_task_verifies_new_output_and_preserves_restaurant_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            workspace = root / "workspace"
            workspace.mkdir()
            old_leads = [{"name": "Existing Restaurant", "city": "Lahore"}]
            old_path = workspace / "leads_restaurant_lahore.json"
            old_path.write_text(json.dumps(old_leads), encoding="utf-8")
            database_path = root / "office.sqlite3"
            server.initialize_database(database_path)
            runner = TaskRunner(database_path, root=workspace)

            def execute_discovery(_task):
                (workspace / "leads_all_lahore.json").write_text(
                    json.dumps([{
                        "name": "New Clinic",
                        "category": "clinic",
                        "city": "Lahore",
                        "source": "OpenStreetMap",
                        "date": "2026-12-07",
                    }]),
                    encoding="utf-8",
                )
                return ProcessResult(0, "0 new, 0 skipped as already known.\n", "")

            try:
                with patch.object(runner, "_execute_task", side_effect=execute_discovery):
                    runner.start()
                    task = runner.submit("discover")
                    completed = runner.wait_for_task(task["id"], 5)
                self.assertEqual(completed["status"], "completed")
                self.assertEqual(completed["result"]["lead_count"], 1)
                self.assertEqual(
                    completed["result"]["output_file"], "leads_all_lahore.json"
                )
                self.assertEqual(
                    json.loads(old_path.read_text(encoding="utf-8")), old_leads
                )
            finally:
                runner.shutdown()


if __name__ == "__main__":
    unittest.main()

import os
import tempfile
import unittest

from fastapi.testclient import TestClient

from backend.auth import create_access_token, decode_access_token, hash_password, verify_password
from backend.journal.store import JournalStore
from backend.main import app


class AuthModuleTests(unittest.TestCase):
    def test_password_hash_and_verify(self):
        pw_hash = hash_password("Secret123!")
        self.assertNotEqual(pw_hash, "Secret123!")
        self.assertTrue(verify_password("Secret123!", pw_hash))
        self.assertFalse(verify_password("WrongPass!", pw_hash))

    def test_jwt_roundtrip(self):
        token = create_access_token("usr_abc123", "irshad_test", "trader")
        payload = decode_access_token(token)
        self.assertEqual(payload["sub"], "usr_abc123")
        self.assertEqual(payload["username"], "irshad_test")
        self.assertEqual(payload["role"], "trader")

    def test_journal_store_user_crud(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "test_auth.db")
            store = JournalStore(db_path=db_path)
            try:
                user = store.create_user(
                    username="Alice_Trader",
                    password_hash=hash_password("Pass1234!"),
                    full_name="Alice",
                )
                self.assertTrue(user["user_id"].startswith("usr_"))
                self.assertEqual(user["username"], "alice_trader")
                fetched = store.get_user_by_username("alice_trader")
                self.assertIsNotNone(fetched)
                self.assertEqual(fetched["user_id"], user["user_id"])
                self.assertTrue(verify_password("Pass1234!", fetched["password_hash"]))
            finally:
                store.close()

    def test_protected_control_requires_auth(self):
        client = TestClient(app)
        res = client.post("/api/control", json={"action": "stop"})
        self.assertEqual(res.status_code, 401)
        res_me = client.get("/api/auth/me")
        self.assertEqual(res_me.status_code, 401)


if __name__ == "__main__":
    unittest.main()

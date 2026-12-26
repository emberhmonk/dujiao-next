"""Check the production initializer without touching the operator's .env."""
import pathlib
import re
import shutil
import stat
import subprocess
import tempfile
import unittest


class ProductionInitializerTest(unittest.TestCase):
    def test_credentials_are_valid_private_and_never_overwritten(self):
        source = pathlib.Path(__file__).resolve().parents[1] / 'init-production.sh'
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            script = root / 'scripts' / source.name
            script.parent.mkdir()
            shutil.copyfile(source, script)
            first = subprocess.run(['bash', str(script)], capture_output=True, text=True)
            self.assertEqual(first.returncode, 0, first.stderr)
            env = root / '.env'
            before = env.read_bytes()
            values = dict(line.split('=', 1) for line in before.decode().splitlines())
            self.assertEqual(stat.S_IMODE(env.stat().st_mode), 0o600)
            secrets = [values[key] for key in ('APP_SECRET_KEY', 'JWT_SECRET', 'USER_JWT_SECRET')]
            self.assertEqual(len(set(secrets)), 3)
            for secret in secrets:
                self.assertRegex(secret, r'^[0-9a-f]{64}$')
                self.assertNotIn(secret, first.stdout + first.stderr)
            password = values['ADMIN_PASSWORD']
            self.assertGreaterEqual(len(password), 24)
            for character_class in (r'[A-Z]', r'[a-z]', r'[0-9]', r'[^a-zA-Z0-9]'):
                self.assertIsNotNone(re.search(character_class, password))
            self.assertNotIn(password, first.stdout + first.stderr)
            second = subprocess.run(['bash', str(script)], capture_output=True, text=True)
            self.assertNotEqual(second.returncode, 0)
            self.assertEqual(env.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()

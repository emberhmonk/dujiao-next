"""Exercise installer safety without changing the host or starting containers."""
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest


class VPSInstallerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = pathlib.Path(self.tmp.name)
        (self.root / 'scripts').mkdir()
        source = pathlib.Path(__file__).resolve().parents[1]
        for name in ('start-vps.sh', 'init-production.sh'):
            shutil.copyfile(source / name, self.root / 'scripts' / name)
        bin_dir = self.root / 'bin'
        bin_dir.mkdir()
        commands = {
            'id': 'echo 0',
            'swapon': 'echo existing-swap',
            'docker': 'printf "%s\\n" "$*" >> "$CALLS"',
            'systemctl': '[ "${MOCK_ACTIVE:-0}" = 1 ]',
            'systemd-run': 'printf "%s\\n" "$*" >> "$CALLS"',
        }
        for name, body in commands.items():
            p = bin_dir / name
            p.write_text('#!/bin/sh\n' + body + '\n')
            p.chmod(0o755)
        self.env = {**os.environ, 'PATH': str(bin_dir) + ':' + os.environ['PATH'],
                    'CALLS': str(self.root / 'calls')}

    def run_installer(self, shop='shop.example.com', admin='admin.example.com'):
        return subprocess.run(['bash', str(self.root / 'scripts/start-vps.sh'), shop, admin],
                              env=self.env, capture_output=True, text=True)

    def test_repeat_preserves_credentials_and_hides_secrets(self):
        first = self.run_installer()
        self.assertEqual(first.returncode, 0, first.stderr)
        env_file = self.root / '.env'
        saved = env_file.read_bytes()
        self.assertEqual(env_file.stat().st_mode & 0o777, 0o600)
        values = dict(line.split('=', 1) for line in saved.decode().splitlines())
        for key in ('ADMIN_PASSWORD', 'APP_SECRET_KEY', 'JWT_SECRET', 'USER_JWT_SECRET'):
            self.assertNotIn(values[key], first.stdout + first.stderr)
        again = self.run_installer()
        self.assertEqual(again.returncode, 0, again.stderr)
        self.assertEqual(saved, env_file.read_bytes())
        calls = (self.root / 'calls').read_text()
        self.assertIn('config --quiet', calls)
        self.assertIn('caddy validate', calls)
        self.assertIn('up -d --build --wait --wait-timeout 180', calls)

    def test_invalid_or_conflicting_domains_do_not_replace_settings(self):
        for domain in ('https://shop.example.com', 'shop.example.com;id', '*.example.com'):
            self.assertNotEqual(self.run_installer(domain).returncode, 0)
        self.assertFalse((self.root / '.env').exists())
        self.assertEqual(self.run_installer().returncode, 0)
        saved = (self.root / '.env').read_bytes()
        self.assertNotEqual(self.run_installer('other.example.com').returncode, 0)
        self.assertEqual(saved, (self.root / '.env').read_bytes())

    def test_active_build_does_not_start_a_second_job(self):
        self.env['MOCK_ACTIVE'] = '1'
        self.assertEqual(self.run_installer().returncode, 0)
        self.assertFalse((self.root / '.env').exists())
        self.assertNotIn('up -d --build', (self.root / 'calls').read_text())


if __name__ == '__main__':
    unittest.main()

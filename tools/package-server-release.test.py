import importlib.util
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location('packager', Path(__file__).with_name('package-server-release.py'))
packager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packager)

class ReleasePackageTests(unittest.TestCase):
    def test_runtime_bundle_has_one_version_and_excludes_private_or_old_files(self):
        with tempfile.TemporaryDirectory(prefix='guildsync-package-') as temp:
            root = Path(temp)
            def write(name, text):
                file = root / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text)
            write('VERSION', '1.4.0\n')
            write('tools/sync-manual.mjs', 'export {};')
            write('manual/banking.html', '<h1>Receipt help</h1>')
            server = 'NodeJS/GuildSync-Backend-Server'
            bot = 'NodeJS/GuildSync-Discord-Bot'
            for service in [server, bot]:
                write(service+'/package.json', json.dumps({'version':'1.4.0'}))
                write(service+'/package-lock.json', json.dumps({'version':'1.4.0','packages':{'':{'version':'1.4.0'}}}))
                write(service+'/.env.example', 'SECRET=YOUR_SECRET\n')
                write(service+'/.env', 'SECRET=private\n')
                write(service+'/credentials.json', '{"secret":"private"}')
                write(service+'/node_modules/secret.js', 'private')
            write(server+'/guildsync-backend-server.js', 'export const ok=true;')
            write(server+'/release-version.js', 'export const version="1.4.0";')
            write(server+'/system-log.js', 'export const logger=true;')
            write(server+'/system-health-runtime.js', 'export const health=true;')
            write(server+'/migrations/20261202_system_health.sql', 'CREATE TABLE guildsync_health_history(id INT);')
            write(bot+'/src/system-health-runtime.js', 'export const health=true;')
            write(bot+'/logs/health-fallback/private.jsonl', 'private')
            write(server+'/migrations/20261202_system_logs.sql', 'CREATE TABLE guildsync_system_logs(id INT);')
            write(server+'/logs/system-fallback/system-log-private.jsonl', 'private')
            write(bot+'/logs/system-fallback/system-log-private.jsonl', 'private')
            write(bot+'/src/system-log-core.js', 'export const logger=true;')
            write(server+'/public/index.html', '<script src="assets/app.js"></script>')
            write(server+'/public/assets/app.js', 'const version="1.4.0";')
            write(server+'/mafia/index.html', '<script src="app.js"></script>')
            write(server+'/mafia/app.js', 'const ok=true;')
            write(server+'/mafia/styles.css', 'body{}')
            write(server+'/public/downloads/old.zip', 'old')
            write(server+'/public/manual/banking.html', '<h1>Receipt help</h1>')
            write(server+'/web/package.json', '{}')
            write(server+'/web/package-lock.json', '{}')
            write(server+'/web/index.html', '<div id="app"></div>')
            write(server+'/web/src/main.js', 'export {};')
            write(server+'/web/node_modules/private.js', 'private')
            write(server+'/web/.env', 'private')
            write(server+'/public/private.json', 'private')
            write(server+'/migrations/test.sql', 'SELECT 1;')
            write(bot+'/src/guildsync-discord-bot.js', 'console.log("bot");')
            write(bot+'/src/commands/raffle.js', 'export const command=true;')
            output = root/'release.zip'
            packager.package_release(root, output, '1.4.0')
            with zipfile.ZipFile(output) as archive:
                names = archive.namelist()
                self.assertIn('GuildSync-Server/VERSION', names)
                for name in ['tools/sync-manual.mjs', 'manual/banking.html', server+'/public/manual/banking.html', server+'/web/package.json', server+'/web/package-lock.json', server+'/web/index.html', server+'/web/src/main.js']:
                    self.assertIn('GuildSync-Server/'+name, names)
                self.assertIn('GuildSync-Server/'+bot+'/src/commands/raffle.js', names)
                self.assertIn('GuildSync-Server/'+server+'/public/assets/app.js', names)
                self.assertIn('GuildSync-Server/'+server+'/system-log.js', names)
                self.assertIn('GuildSync-Server/'+server+'/system-health-runtime.js', names)
                self.assertIn('GuildSync-Server/'+server+'/migrations/20261202_system_health.sql', names)
                self.assertIn('GuildSync-Server/'+bot+'/src/system-health-runtime.js', names)
                self.assertIn('GuildSync-Server/'+server+'/migrations/20261202_system_logs.sql', names)
                self.assertIn('GuildSync-Server/'+bot+'/src/system-log-core.js', names)
                self.assertFalse(any('/logs/' in name or name.endswith('.jsonl') for name in names))
                self.assertIn('GuildSync-Server/'+server+'/mafia/index.html', names)
                self.assertIn('GuildSync-Server/'+server+'/mafia/app.js', names)
                self.assertIn('GuildSync-Server/'+server+'/mafia/styles.css', names)
                self.assertEqual(archive.read('GuildSync-Server/VERSION').decode().strip(), '1.4.0')
                self.assertFalse(any(name.endswith('/.env') or 'credentials' in name or '/node_modules/' in name or '/downloads/' in name or 'private.json' in name for name in names))
            write(bot+'/package.json', json.dumps({'version':'1.0.0'}))
            with self.assertRaises(ValueError):
                packager.package_release(root, root/'bad.zip', '1.4.0')
            self.assertFalse((root/'bad.zip').exists())

if __name__ == '__main__':
    unittest.main()

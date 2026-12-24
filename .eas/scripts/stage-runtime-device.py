"""Install the verified candidates on one private, explicitly tagged Expo QA device."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlencode, urlsplit
from zipfile import ZipFile

PROJECT = '4cccbf73-48e7-430c-a0f7-f43fed1b6720'
TAG = 'android-runtime-v18'
LAUNCHER = 'org.rootenterprise.candidatecheck'
ARCHIVE_HASH = 'd10129e97b54e31846d9e28c206158f4612bdeb474239c656770da0ef25dd74c'
ARCHIVE_SIZE = 52847650
API = 'https://api.expo.dev/v2/device-run-sessions'
CANDIDATES = json.loads(Path(__file__).with_name('runtime-candidates.json').read_text())


def check(value, message):
    if not value:
        raise RuntimeError(message)


def api_get(path):
    token = os.environ.get('EXPO_TOKEN')
    check(token and '\n' not in token and '\r' not in token, 'Workflow identity is unavailable.')
    result = subprocess.run(['curl', '--silent', '--fail', '--max-time', '25', '--header', '@-', API + path],
                            input=f'Authorization: Bearer {token}\n', capture_output=True, text=True)
    check(result.returncode == 0, 'Expo could not read the project simulator session.')
    return json.loads(result.stdout)['data']


def private_device(state):
    return (state.get('appId') == PROJECT and TAG in state.get('tags', []) and
            state.get('type') == 'agent-device' and state.get('platform') == 'android' and
            state.get('publicPreview') is False and state.get('status') in ('new','queued','starting','in-progress'))


def find_device():
    query = '?' + urlencode(dict(appId=PROJECT, tags=TAG, platforms='android', types='agent-device', limit=30))
    print('Waiting for one tagged private Android device.', flush=True)
    until = time.monotonic() + 300
    while time.monotonic() < until:
        matches = [s for s in api_get(query)['sessions'] if private_device(s)]
        check(len(matches) <= 1, 'Multiple active private devices match. Stop overlapping requests before retrying.')
        if matches:
            return matches[0]['id']
        time.sleep(5)
    raise RuntimeError('No matching private device started within the staging window.')


def download_launcher(url, dest):
    check(isinstance(url, str) and urlsplit(url).scheme == 'https' and urlsplit(url).hostname and
          all(ord(ch) >= 32 and ch not in '\\"' for ch in url), 'A fresh private HTTPS launch archive is required.')
    result = subprocess.run(['curl','--fail','--silent','--location','--proto','=https','--proto-redir','=https',
                             '--retry','1','--max-time','90','--max-filesize',str(ARCHIVE_SIZE),
                             '--config','-','--output',str(dest)], input=f'url = "{url}"\n', text=True,
                            capture_output=True)
    check(result.returncode == 0, 'Private launcher download failed. Use a freshly issued launch archive.')


def unpack(archive, folder):
    check(archive.stat().st_size == ARCHIVE_SIZE and hashlib.sha256(archive.read_bytes()).hexdigest() == ARCHIVE_HASH,
          'The outer archive does not match the verified test launcher.')
    with ZipFile(archive) as package:
        expected = {'assets/apks/' + app['file'] for app in CANDIDATES.values()}
        names = [n for n in package.namelist() if n.startswith('assets/apks/')]
        check(len(names) == len(expected) == 8 and set(names) == expected, 'The candidate inventory changed.')
        for app in CANDIDATES.values():
            data = package.read('assets/apks/' + app['file'])
            check(hashlib.sha256(data).hexdigest() == app['sha256'], 'Digest differs for ' + app['file'])
            (folder / app['file']).write_bytes(data)


def device_env(connection):
    env = {k: os.environ[k] for k in ('PATH','HOME','TMPDIR') if k in os.environ}
    base = connection.get('agentDeviceRemoteSessionUrl')
    secret = connection.get('agentDeviceRemoteSessionToken')
    check(base and urlsplit(base).scheme == 'https' and secret, 'Remote project controller is not ready.')
    env.update(AGENT_DEVICE_DAEMON_BASE_URL=base, AGENT_DEVICE_DAEMON_AUTH_TOKEN=secret)
    return env


def command(cli, env, args):
    try:
        result = subprocess.run([cli, *args, '--platform', 'android', '--json'], env=env,
                                capture_output=True, text=True, timeout=200)
    except subprocess.TimeoutExpired:
        raise RuntimeError('Android controller timed out on ' + args[0]) from None
    check(result.returncode == 0, 'Android controller failed on ' + args[0])
    return result.stdout


def require_packages(output, packages):
    # Exact package names may be rendered as fields or elements depending on the controller version.
    json.loads(output)
    for name in packages:
        pattern = r'(?<![\w.])' + re.escape(name) + r'(?![\w.])'
        check(re.search(pattern,output), 'Missing installed Android package ' + name)


def main(cli):
    os.umask(0o077)
    receipt = Path('install-receipt.json')
    receipt.unlink(missing_ok=True)
    session = find_device()
    check(re.fullmatch(r'[0-9a-f-]{36}', session), 'Invalid simulator identifier.')
    state = api_get('/' + session)
    check(private_device(state) and state['id'] == session, 'Project device identity changed.')
    with tempfile.TemporaryDirectory() as private:
        folder = Path(private)
        archive = folder / 'launcher.apk'
        download_launcher(state.get('applicationArchiveUrl'), archive)
        unpack(archive, folder)
        print('All eight candidate APK digests match.', flush=True)
        deadline = time.monotonic() + 900
        while state['status'] != 'in-progress' or not state.get('remoteConfig'):
            check(private_device(state) and time.monotonic() < deadline, 'Private simulator did not become ready.')
            time.sleep(5)
            state = api_get('/' + session)
        check(private_device(state) and state['id'] == session, 'Project device identity changed.')
        env = device_env(state['remoteConfig'])
        require_packages(command(cli, env, ['apps','--all']), [LAUNCHER, 'com.android.settings', 'com.android.chrome'])
        for key, app in CANDIDATES.items():
            command(cli, env, ['install', app['package'], str(folder / app['file'])])
            print('Installed', key, app['version'], app['code'], flush=True)
        require_packages(command(cli, env, ['apps','--all']), [a['package'] for a in CANDIDATES.values()])
    payload = dict(session_id=session, packages={k:a['sha256'] for k,a in CANDIDATES.items()})
    receipt.write_text(json.dumps(payload, indent=2) + '\n')
    print('INSTALL_RECEIPT ' + json.dumps(payload, separators=(',',':')), flush=True)


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except (RuntimeError, OSError, ValueError, KeyError) as exc:
        # Network and controller output can contain private URLs. Print only our own diagnostics.
        sys.exit(str(exc) if isinstance(exc,RuntimeError) else 'The private project staging step did not finish.')

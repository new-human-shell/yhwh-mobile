"""Give the simulator file browser a home folder with an audible movie."""
import json
import shutil
import sys
from pathlib import Path

documents = Path(sys.argv[1]) / "Documents"
home = documents / "TestMovies"
home.mkdir(parents=True, exist_ok=True)
shutil.copy(Path(__file__).with_name("mix-check.mp4"), home)
state = documents / ".yhwh"
state.mkdir(exist_ok=True)
(state / "state-0.json").write_text(json.dumps({
    "revision": 0,
    "value": {
        "home": {"id": home.as_uri(), "uri": home.as_uri(), "folder": True, "name": home.name,
                 "mime": "inode/directory", "parent": None, "size": None, "modified": None}
    }
}))

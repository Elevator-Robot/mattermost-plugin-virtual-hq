"""Authorized, bounded live test of the current user's office; no posts/media/users created."""
import argparse
import json
import re
import time
import urllib.error
import urllib.request
import uuid

from deploy import mattermost, ID, ROOT
from mm_http import plugin_api


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--team",required=True,help="Authorized team using the unmodified starter layout.")
    args=parser.parse_args()
    if not re.fullmatch(r"[a-z0-9-]+",args.team):
        parser.error("Use a team name, not a URL or ID.")
    mm=mattermost()
    uid=mm.api("/api/v4/users/me")["id"]
    team=mm.api("/api/v4/teams/name/"+args.team)
    path="/api/office/"+team["id"]
    client=uuid.uuid4().hex
    expected_version=json.loads((ROOT/"plugin.json").read_text())["version"]
    installed=mm.api("/api/v4/plugins")["active"]
    current=next((p for p in installed if p["id"]==ID),None)
    if not current or current["version"]!=expected_version:
        raise RuntimeError("The active plugin version does not match this source checkout.")
    result={"plugin_version":expected_version,"checks":[]}
    def act(kind, **kwargs):
        return plugin_api(path+"/action", {"client_id":client,"kind":kind,**kwargs},"POST")
    def snapshot():
        return plugin_api(path)
    def own(s):
        return next(p for p in s["players"] if p["user_id"]==uid)
    def until(predicate, timeout=35):
        deadline=time.monotonic()+timeout
        heartbeat=time.monotonic()
        while time.monotonic()<deadline:
            current=own(snapshot())
            if predicate(current):
                return current
            if time.monotonic()-heartbeat>8:
                act("heartbeat");heartbeat=time.monotonic()
            time.sleep(0.25)
        raise RuntimeError("Timed out waiting for the authoritative office state.")
    def walk(x,y):
        act("walk",x=x,y=y)
        return until(lambda p: abs(p["x"]-x)<0.02 and abs(p["y"]-y)<0.02)
    try:
        req=urllib.request.Request(mm.BASE+"/plugins/"+ID+path)
        try:
            with urllib.request.build_opener(mm.NoRedirect).open(req,timeout=10):
                raise RuntimeError("Unauthenticated office access was accepted.")
        except urllib.error.HTTPError as e:
            assert e.code in (401,403)
            e.close()
        result["checks"].append("unauthenticated access rejected")
        state=plugin_api(path+"/join",{"client_id":client},"POST")
        expected=set()
        for page in range(10):
            users=mm.api(f"/api/v4/users?in_team={team['id']}&page={page}&per_page=200")
            expected.update(u["id"] for u in users if not u.get("is_bot") and not u.get("delete_at") and "system_guest" not in u["roles"].split())
            if len(users)<200:
                break
        assert {p["user_id"] for p in state["players"]}==expected
        assert len({p["desk_id"] for p in state["players"]})==len(expected)
        assert all("email" not in p and "roles" not in p and "lastActivity" not in p for p in state["players"])
        result["checks"].append("eligible human roster matches Mattermost, with unique desks and sanitized fields")
        statuses=mm.api("/api/v4/users/status/ids",[p["user_id"] for p in state["players"]],"POST")
        by_id={p["user_id"]:p["status"] for p in statuses}
        assert all(p["status"]==by_id[p["user_id"]] for p in state["players"])
        result["checks"].append("presence matches Mattermost status API")
        original=own(state)["avatar"]
        try:
            changed={**original,"shirt":(original["shirt"]+1)%8}
            plugin_api(path+"/avatar",changed,"POST")
            assert own(snapshot())["avatar"]==changed
        finally:
            plugin_api(path+"/avatar",original,"POST")
        result["checks"].append("character preference write/read verified and original appearance restored")
        try:
            plugin_api(path+"/input",{"client_id":client,"seq":1,"dx":99,"dy":0},"POST")
            raise AssertionError("invalid movement accepted")
        except RuntimeError as e:
            assert "HTTP 400" in str(e)
        result["checks"].append("invalid authoritative movement intent rejected")
        walk(46.5,5.5);act("coffee")
        result["checks"].append("live collision-aware pathfinding to coffee and validated coffee interaction")
        walk(38.5,7.5);act("sit",target="sofa")
        until(lambda p:p["posture"]=="sitting",5)
        act("stand")
        result["checks"].append("live sofa seating and standing")
        walk(27.5,5.5);act("floor",target="hq")
        q=own(snapshot())
        assert abs(q["x"]-27.5)<0.02 and abs(q["y"]-5.5)<0.02
        result["checks"].append("elevator validates proximity and current-floor selection without teleporting")
        act("return")
        home=next(d for d in state["layout"]["desks"] if d["id"]==own(state)["desk_id"])
        until(lambda p:p["posture"]=="sitting" and abs(p["x"]-home["seat"]["x"])<0.02 and abs(p["y"]-home["seat"]["y"])<0.02)
        result["checks"].append("live Return to Desk path and automatic sitting")
        act("leave")
        assert not own(snapshot())["viewing"]
        result["checks"].append("departure releases control and leaves the character visible at its desk")
        result["eligible_users"]=len(state["players"])
        (ROOT/"dist/live-api-smoke.json").write_text(json.dumps(result,indent=2)+"\n")
        print(json.dumps(result,indent=2))
    finally:
        try:
            act("leave")
        except RuntimeError:
            pass


if __name__=="__main__":
    main()

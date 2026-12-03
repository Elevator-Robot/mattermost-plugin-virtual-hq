"""Associate explicitly selected existing team channels with Virtual HQ rooms."""
import argparse
import json
import re

from deploy import mattermost
from mm_http import plugin_api


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--team",required=True,help="Existing eligible team name.")
    parser.add_argument("--expected-user",required=True,help="Expected administrator username.")
    parser.add_argument("--room",action="append",required=True,metavar="ROOM=CHANNEL",
                        help="Existing room ID and channel name; repeat for each link.")
    parser.add_argument("--apply",action="store_true",help="Apply missing room links; never replace existing links.")
    args=parser.parse_args()
    if not re.fullmatch(r"[a-z0-9-]+",args.team):
        parser.error("Use a team name, not a URL or ID.")
    desired={}
    for value in args.room:
        room,sep,name=value.partition("=")
        if not sep or not re.fullmatch(r"[a-z0-9_-]+",room) or not re.fullmatch(r"[a-z0-9_-]+",name) or room in desired:
            parser.error("Each --room must be a unique ROOM=CHANNEL name.")
        desired[room]=name
    mm=mattermost()
    user=mm.api("/api/v4/users/me")
    if user["username"]!=args.expected_user or "system_admin" not in user["roles"].split():
        raise RuntimeError("Verify the expected system-administrator desktop identity before configuring.")
    team=mm.api("/api/v4/teams/name/"+args.team)
    admin=plugin_api("/api/admin")
    settings=admin["settings"]
    tid=team["id"]
    if tid not in settings["eligible_team_ids"]:
        raise RuntimeError("The selected team is not eligible; refusing unrelated settings changes.")
    links=dict(settings["room_channels"].get(tid,{}))
    resolved=[]
    for room,name in desired.items():
        channel=mm.api(f"/api/v4/teams/{tid}/channels/name/{name}")
        member=mm.api(f"/api/v4/channels/{channel['id']}/members/{user['id']}")
        if channel["team_id"]!=tid or channel["delete_at"] or member["user_id"]!=user["id"]:
            raise RuntimeError("Channel/team membership verification failed.")
        if room in links and links[room]!=channel["id"]:
            raise RuntimeError(f"Room {room} already has an administrator-selected channel; preserving it.")
        links[room]=channel["id"]
        resolved.append({"room":room,"channel":channel["name"]})
    if args.apply:
        settings["room_channels"]={**settings["room_channels"],tid:links}
        saved=plugin_api("/api/admin",settings,"POST")["settings"]
        readback=plugin_api("/api/admin")["settings"]
        if readback["room_channels"].get(tid)!=links or readback["version"]!=saved["version"]:
            raise RuntimeError("Office settings read-back failed.")
    print(json.dumps({"team":team["name"],"applied":args.apply,"room_channels":resolved},indent=2))


if __name__=="__main__":
    main()

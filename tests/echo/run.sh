#!/bin/bash
cd "$(dirname "$0")"; python claude_sim.py & P=$!; sleep 2; python ha_sim.py; kill $P

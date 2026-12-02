# Problem Formulation & Search Algorithms

This document explains the AI part of the project: how a cPanel hosting problem is formulated as a state-space search, and how the four search algorithms (BFS, DFS, UCS, A*) solve it.

## Problem Formulation

Example problem: "The website is down — find the cause."

- Initial state: the website is not responding; nothing has been checked yet.
- Actions: run one check through an MCP tool (read error logs, test the database connection, check disk space, check file permissions, check DNS).
- Transition model: each check gives a result (OK / problem found) and moves to a new state with one more fact known.
- Goal test: the cause of the failure is found.
- Path cost: every check has a cost (time/effort). Quick checks like reading logs cost less than slow ones like a full disk scan.

The hosting account is treated as a graph: each node is a check, and each edge leads to the next possible check.

## Search Algorithms

- BFS (Breadth-First Search): checks level by level. Finds the cause with the fewest checks, but may test many nodes.
- DFS (Depth-First Search): follows one path deeply first. Uses little memory, but may go down a wrong path.
- UCS (Uniform-Cost Search): always expands the cheapest path so far. Finds the lowest total-cost sequence of checks.
- A* Search: like UCS, but also uses a heuristic estimate of the remaining cost, so it reaches the goal faster.

## How It Runs

Each search function calls the MCP tools as it visits nodes and prints the visiting order, so the lab demo shows exactly how each algorithm explores the graph and which one reaches the goal with the lowest cost.

---
Contribution by Ali Nawaz (CSC-25F-018), AI Lab group project.

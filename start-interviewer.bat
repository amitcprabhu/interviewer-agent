@echo off
start "Download Ollama model" cmd /k "ollama pull qwen3:4b"
start "AI Interviewer" cmd /k "cd /d C:\applications\interviewer-agent && npm.cmd run interviewer"
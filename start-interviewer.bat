@echo off
start "Download Ollama model" cmd /k "ollama pull deepseek-r1:8b"
start "AI Interviewer" cmd /k "cd /d C:\applications\interviewer-agent && npm.cmd run interviewer"
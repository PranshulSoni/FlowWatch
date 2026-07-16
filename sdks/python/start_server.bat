@echo off
:: Option 1: Run in a separate visible window
:: The empty quotes "" give the new window a blank title.
:: start "" "python" "main.py"

:: Option 2: Run completely hidden in the background using PowerShell
:: Replace 'python' with your command and 'main.py' with your arguments.
powershell.exe -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden 'python' -ArgumentList 'main.py'"

echo Server started in the background! You can now close this terminal.

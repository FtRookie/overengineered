# Starts a Server & Clients test in Studio: brings Studio's window to the front, picks "Server & Clients" in the test
# dropdown at the top left, enters the player count and presses Play. With -Back it picks "Test" in the dropdown again,
# the mode `studio-mcp.js play` starts; run it once the session has ended. Clicks at fixed offsets in Studio's window,
# so it takes the mouse and the keyboard focus while it runs.
#
# The test accounts start from default settings every session; -Data is settings JSON merged over those defaults, as
# the player's settings row holds them. It is written to .studiotest.json, which Rojo syncs before Play copies the place.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .claude/skills/run-overengineered/studio-servers.ps1 [-Players 2] [-Data '{"replication":{"pvp":false}}']
#   powershell -NoProfile -ExecutionPolicy Bypass -File .claude/skills/run-overengineered/studio-servers.ps1 -Back
#   ... -Place newmap   the window of newmap.rbxl, when more than one .rbxl is open
#
# Exit codes: 0 done; 2 no Studio window; 3 could not take the focus; 4 -Data is not a JSON object.
param([int]$Players = 2, [string]$Data = "{}", [switch]$Back, [string]$Place = "*")

$ErrorActionPreference = "Stop"

if (-not $Back) {
	try { $parsed = ConvertFrom-Json $Data } catch { $parsed = $null }
	if ($parsed -isnot [System.Management.Automation.PSCustomObject]) { Write-Output "-Data is not a JSON object"; exit 4 }

	# without a byte order mark, which Windows PowerShell's UTF8 encoding writes
	$testFile = Join-Path (Resolve-Path "$PSScriptRoot/../../..") ".studiotest.json"
	[System.IO.File]::WriteAllText($testFile, $Data + "`n", (New-Object System.Text.UTF8Encoding $false))
}

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class StudioUi {
	public struct Rect { public int Left, Top, Right, Bottom; }
	[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
	[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
	[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
	[DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
	[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out Rect rect);
	[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
	[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
	[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
"@
Add-Type -AssemblyName System.Windows.Forms

# pixel offsets read off a screenshot of the maximised window at 100% scaling (2026-12-10)
$testDropdown = @(60, 63)
$testOption = @(46, 101) # the list opens below the dropdown: Test, Test Here, Run, Server & Clients
$serverOption = @(86, 188)
$playerCount = @(318, 63) # shown in place of the stop button once Server & Clients is picked
$playButton = @(141, 63)

# without it the window rect and the cursor are in scaled coordinates on a display above 100%
[void][StudioUi]::SetProcessDPIAware()

# the edit window, by its title: a Server & Clients session adds windows titled "Server" and "Place1"
$studio = Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue |
	Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*\$Place.rbxl - Roblox Studio" } |
	Select-Object -First 1
if ($null -eq $studio) { Write-Output "no Studio window"; exit 2 }
$window = $studio.MainWindowHandle

# warns whoever is at the keyboard before the mouse and focus are taken: three rising beeps over about two seconds
foreach ($tone in 660, 880, 1100) { [console]::Beep($tone, 150); Start-Sleep -Milliseconds 500 }

# the Alt+Tab switch, as studio-save.ps1 does: SetForegroundWindow is refused to a process without the focus
if ([StudioUi]::IsIconic($window)) { [void][StudioUi]::ShowWindow($window, 9) }
[StudioUi]::SwitchToThisWindow($window, $true)
Start-Sleep -Milliseconds 400
if ([StudioUi]::GetForegroundWindow() -ne $window) { Write-Output "could not take the focus"; exit 3 }

$rect = New-Object StudioUi+Rect
[void][StudioUi]::GetWindowRect($window, [ref]$rect)
$left = $rect.Left
$top = $rect.Top

function Click([int[]]$at) {
	[void][StudioUi]::SetCursorPos($left + $at[0], $top + $at[1])
	Start-Sleep -Milliseconds 80
	[StudioUi]::mouse_event(0x2, 0, 0, 0, [UIntPtr]::Zero)
	Start-Sleep -Milliseconds 40
	[StudioUi]::mouse_event(0x4, 0, 0, 0, [UIntPtr]::Zero)
	Start-Sleep -Milliseconds 500
}

Click $testDropdown
if ($Back) {
	Click $testOption
	Write-Output "test mode: Test"
	exit 0
}

Click $serverOption
Click $playerCount
[System.Windows.Forms.SendKeys]::SendWait("^a$Players{ENTER}")
Start-Sleep -Milliseconds 300
Click $playButton
Write-Output "started Server & Clients with $Players player(s)"
exit 0

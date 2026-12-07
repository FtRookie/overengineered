# One-off setup for save export codes: gives this game its signing key and prints the public key to share.
#
#   powershell -ExecutionPolicy Bypass -File scripts/setup-save-export.ps1
#
# Needs Node (already required by the project) and an Open Cloud API key with universe:read and universe:write
# for this experience (Creator Dashboard > Open Cloud > API Keys). Safe to run again: an existing key is kept,
# because replacing it would invalidate every code already issued.

$ErrorActionPreference = "Stop"

$universeId = Read-Host "Universe ID (Creator Dashboard > experience menu > Copy Universe ID)"
$secureKey = Read-Host "Open Cloud API key" -AsSecureString
$apiKey = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey))

$base = "https://apis.roblox.com/creator-configs-public-api/v1/configs/universes/$universeId/repositories/InExperienceConfig"
$headers = @{ "x-api-key" = $apiKey }

function Get-PublishedKey {
	$config = Invoke-RestMethod -Method Get -Uri $base -Headers $headers
	if ($config.entries -and $config.entries.PRIVATESAVETOKEN) { return [string]$config.entries.PRIVATESAVETOKEN }
	return $null
}

$privateKey = Get-PublishedKey
if ($privateKey) {
	Write-Host "PRIVATESAVETOKEN is already set; keeping it."
} else {
	Write-Host "Publishing the config also publishes any other unpublished draft changes in this experience's configs."
	if ((Read-Host "Continue? (y/n)") -ne "y") { exit 1 }

	$bytes = New-Object byte[] 32
	[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
	$privateKey = ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""

	$draft = Invoke-RestMethod -Method Patch -Uri "$base/draft" -Headers $headers -ContentType "application/json" `
		-Body (@{ entries = @{ PRIVATESAVETOKEN = $privateKey } } | ConvertTo-Json -Compress)
	$publish = @{ draftHash = $draft.draftHash; message = "Save export signing key"; deploymentStrategy = "Immediate" }
	Invoke-RestMethod -Method Post -Uri "$base/publish" -Headers $headers -ContentType "application/json" `
		-Body ($publish | ConvertTo-Json -Compress) | Out-Null

	# a key without universe:write can answer success without applying anything
	if ((Get-PublishedKey) -ne $privateKey) { throw "The config did not change: check the API key has universe:write." }
	Write-Host "PRIVATESAVETOKEN published."
}

if ($privateKey -notmatch "^[0-9a-fA-F]{64}$") { throw "PRIVATESAVETOKEN is not a 64-character hex string." }

# Ed25519 public key of the 32-byte seed, as rbx-cryptography's EdDSA.PublicKey derives it; the seed goes over stdin
$derive = 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const c=require("crypto");' +
	'const k=c.createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),Buffer.from(s.trim(),"hex")]),format:"der",type:"pkcs8"});' +
	'console.log(c.createPublicKey(k).export({format:"der",type:"spki"}).subarray(12).toString("hex"))})'
$publicKey = ($privateKey | node -e $derive).Trim()

Write-Host ""
Write-Host "Public key (not secret): $publicKey"
Write-Host "Post it on the save export PR, or send it to FtRookie, so ftrookie/oe can accept no2/noe codes."
try { Set-Clipboard -Value $publicKey; Write-Host "(copied to the clipboard)" } catch {}

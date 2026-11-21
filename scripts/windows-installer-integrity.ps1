param(
  [Parameter(Mandatory = $true)][string]$InstallerPath,
  [switch]$Inspect
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Read the mandatory label directly; icacls display names are localized.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class QingsInstallerIntegrity {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
  static extern uint GetNamedSecurityInfo(string name, int type, uint information,
    out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr descriptor);
  [DllImport("advapi32.dll", SetLastError = true)]
  static extern bool GetAce(IntPtr acl, uint index, out IntPtr ace);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr pointer);
  public static int Read(string path) {
    IntPtr owner, group, dacl, sacl, descriptor;
    uint error = GetNamedSecurityInfo(path, 1, 0x10, out owner, out group, out dacl, out sacl, out descriptor);
    if (error != 0) throw new System.ComponentModel.Win32Exception((int)error);
    try {
      if (sacl == IntPtr.Zero) return 8192;
      int count = (ushort)Marshal.ReadInt16(sacl, 4);
      for (uint i = 0; i < count; i++) {
        IntPtr ace;
        if (!GetAce(sacl, i, out ace)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        if (Marshal.ReadByte(ace) != 0x11) continue;
        string sid = new SecurityIdentifier(IntPtr.Add(ace, 8)).Value;
        return int.Parse(sid.Substring(sid.LastIndexOf('-') + 1));
      }
      return 8192; // Unlabeled objects default to Medium.
    } finally { LocalFree(descriptor); }
  }
}
'@

$file = Get-Item -LiteralPath $InstallerPath -Force
function Get-InstallerSecurity {
  if ($file.PSIsContainer) { return [IO.Directory]::GetAccessControl($file.FullName) }
  [IO.File]::GetAccessControl($file.FullName)
}
function Get-InstallerAccess {
  (Get-InstallerSecurity).GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]'Access, Owner, Group')
}
function Get-InstallerHash {
  $stream = [IO.File]::OpenRead($file.FullName)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash($stream)) }
  finally { $stream.Dispose(); $sha.Dispose() }
}
$before = [QingsInstallerIntegrity]::Read($file.FullName)
if ($Inspect) {
  @{ integrity = $before; dacl = (Get-InstallerAccess) } | ConvertTo-Json -Compress
  exit 0
}
if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'Only a regular installer file can be finalized.'
}
if ($before -gt 8192) { throw 'Unexpected installer integrity above Medium; refusing to lower it.' }
$hash = Get-InstallerHash
$access = Get-InstallerAccess
if ($before -lt 8192) {
  # Requires a normal host process. Never elevate or modify directory labels.
  $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
  $originalAccess = Get-InstallerSecurity
  $restoreAccess = New-Object Security.AccessControl.FileSecurity
  $restoreAccess.SetSecurityDescriptorSddlForm($access, [Security.AccessControl.AccessControlSections]::Access)
  try {
    # The file owner can edit its DACL, but Modify alone does not include WRITE_OWNER.
    # Grant only that right temporarily, then restore the exact original DACL.
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($user, [Security.AccessControl.FileSystemRights]::TakeOwnership, [Security.AccessControl.AccessControlType]::Allow)
    $originalAccess.AddAccessRule($rule)
    [IO.File]::SetAccessControl($file.FullName, $originalAccess)
    $message = & $icacls $file.FullName /setintegritylevel M 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Setting installer integrity failed: $message" }
  } finally {
    [IO.File]::SetAccessControl($file.FullName, $restoreAccess)
  }
}
$after = [QingsInstallerIntegrity]::Read($file.FullName)
$unchanged = $hash -eq (Get-InstallerHash)
$sameAccess = $access -eq (Get-InstallerAccess)
if ($after -ne 8192 -or !$unchanged -or !$sameAccess) { throw 'Installer finalization did not pass verification.' }
@{ integrity = $after; previousIntegrity = $before; contentUnchanged = $unchanged; daclUnchanged = $sameAccess } | ConvertTo-Json -Compress

# Called only by the explicit loopback fixture. Nothing is installed in a
# Windows store. Only a public certificate is created by CertificateRequest.
$ErrorActionPreference = 'Stop'
if ($env:EDEN_REMOTE_QA_ROLE -ne 'tls' -or ![Console]::IsOutputRedirected) { exit 2 }
$rsa = $null
$cert = $null
$keyBytes = $null
try {
    $rsa = [System.Security.Cryptography.RSACng]::new(2048)
    if (!$rsa.Key.IsEphemeral) { throw 'Ephemeral CNG key required' }
    $name = [System.Security.Cryptography.X509Certificates.X500DistinguishedName]::new('CN=EDEN loopback fixture')
    $padding = [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
    $sha = [System.Security.Cryptography.HashAlgorithmName]::SHA256
    $req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new($name, $rsa, $sha, $padding)
    $san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress([Net.IPAddress]::Loopback)
    [void]$req.CertificateExtensions.Add($san.Build())
    [void]$req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $usage = [System.Security.Cryptography.OidCollection]::new()
    [void]$usage.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    [void]$req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage,$false))
    $signer = [System.Security.Cryptography.X509Certificates.X509SignatureGenerator]::CreateForRSA($rsa,$padding)
    $now = [DateTimeOffset]::UtcNow
    $serial = [Guid]::NewGuid().ToByteArray()
    $cert = $req.Create($name,$signer,$now.AddMinutes(-1),$now.AddMinutes(2),$serial)
    if ($cert.HasPrivateKey) { throw 'Public certificate expected' }
    $keyBytes = $rsa.Key.Export([System.Security.Cryptography.CngKeyBlobFormat]::Pkcs8PrivateBlob)
    $public = $cert.RawData
    $output = [Console]::OpenStandardOutput()
    $output.Write([BitConverter]::GetBytes([int]$public.Length),0,4)
    $output.Write($public,0,$public.Length)
    $output.Write($keyBytes,0,$keyBytes.Length)
    $output.Flush()
} catch {
    exit 3
} finally {
    if ($keyBytes) { [Array]::Clear($keyBytes,0,$keyBytes.Length) }
    if ($cert) { $cert.Dispose() }
    if ($rsa) { $rsa.Dispose() }
}

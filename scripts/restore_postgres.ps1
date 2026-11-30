<#
.SYNOPSIS
    Restaura un archivo .sql.gz generado por backup_postgres.ps1 en agro_v2_postgres.
.EXAMPLE
    .\scripts\restore_postgres.ps1 -BackupGzPath "C:\dev\agro-erp-berries-v2\backups\postgres\agro_erp_v2_2026-11-29_22-15-00.sql.gz"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$BackupGzPath,
    [string]$ContainerName = "agro_v2_postgres"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupGzPath)) {
    throw "No existe el respaldo: $BackupGzPath"
}

$confirm = Read-Host "ADVERTENCIA: Esto sobrescribirá la base de datos activa en $ContainerName. Escribe SI para continuar"
if ($confirm -ne "SI") {
    Write-Host "Operación cancelada."
    exit 0
}

$tmpSql = [System.IO.Path]::GetTempFileName()
$inStream = [System.IO.File]::OpenRead($BackupGzPath)
$gzip = New-Object System.IO.Compression.GZipStream($inStream, [System.IO.Compression.CompressionMode]::Decompress)
$outStream = [System.IO.File]::Create($tmpSql)
try {
    $gzip.CopyTo($outStream)
} finally {
    $outStream.Dispose()
    $gzip.Dispose()
    $inStream.Dispose()
}

try {
    docker cp $tmpSql "${ContainerName}:/tmp/restore_agro.sql"
    docker exec $ContainerName sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/restore_agro.sql && rm -f /tmp/restore_agro.sql'
    Write-Host "[Restore] Base de datos restaurada correctamente desde $BackupGzPath"
} finally {
    Remove-Item $tmpSql -Force -ErrorAction SilentlyContinue
}

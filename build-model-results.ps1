param([string]$ReportDirectory = (Join-Path $PSScriptRoot 'reports'))
$ErrorActionPreference = 'Stop'
$payload = [ordered]@{
    comparison = @(Import-Csv -LiteralPath (Join-Path $ReportDirectory 'model_comparison.csv'))
    metrics = Get-Content -LiteralPath (Join-Path $ReportDirectory 'metrics.json') -Raw | ConvertFrom-Json
}
$js = 'window.churnModels = ' + (ConvertTo-Json -InputObject $payload -Depth 8 -Compress) + ';'
Set-Content -LiteralPath (Join-Path $PSScriptRoot 'model-results.js') -Value $js -Encoding UTF8

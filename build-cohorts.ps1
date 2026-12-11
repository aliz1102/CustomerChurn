param([Parameter(Mandatory)][string]$Csv)
$ErrorActionPreference = 'Stop'
$rows = @(Import-Csv -LiteralPath $Csv)
$seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$unique = @($rows | Where-Object {
    $key = ($_.PSObject.Properties | Where-Object Name -ne 'cust_id' | ForEach-Object Value) -join [char]31
    $seen.Add($key)
})
function Get-TenureBand($months) {
    if ($months -le 12) { return '1-12 months' }
    if ($months -le 24) { return '13-24 months' }
    if ($months -le 48) { return '25-48 months' }
    return '49-72 months'
}
function New-Summary($cohort) {
    $stats = [ordered]@{
        total = $cohort.Count
        churned = @($cohort | Where-Object churn -eq 'Y').Count
        meanTenure = [Math]::Round(($cohort | Measure-Object -Property tenure -Average).Average, 1)
        groups = [ordered]@{}
    }
    $dimensions = [ordered]@{
        tenure = { Get-TenureBand ([int]$_.tenure) }
        internet = { if ($_.internet -eq 'Y') { 'Internet service' } else { 'No internet service' } }
        ebill = { if ($_.ebill -eq 'Y') { 'Electronic billing' } else { 'Paper billing' } }
        custcat = { $_.custcat }
    }
    foreach ($dimension in $dimensions.Keys) {
        $stats.groups[$dimension] = @($cohort | Group-Object -Property $dimensions[$dimension] | ForEach-Object {
            @{label = $_.Name; total = $_.Count; churned = @($_.Group | Where-Object churn -eq 'Y').Count}
        })
    }
    $stats
}
$cohorts = [ordered]@{ all = (New-Summary $unique) }
foreach ($region in ($unique | Group-Object region)) {
    $cohorts[$region.Name] = New-Summary $region.Group
}
$payload = [ordered]@{ rawRows = $rows.Count; cohorts = $cohorts }
$js = 'window.churnCohorts = ' + (ConvertTo-Json -InputObject $payload -Depth 12 -Compress) + ';'
Set-Content -LiteralPath (Join-Path $PSScriptRoot 'cohorts.js') -Value $js -Encoding UTF8
$payload.cohorts.all | ConvertTo-Json -Depth 5

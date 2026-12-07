$ErrorActionPreference = 'Stop'
$workerDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'worker'
$secretPath = Join-Path $workerDir '.dev.vars'
$wrangler = Join-Path $workerDir 'node_modules/.bin/wrangler.cmd'

if (!(Test-Path -LiteralPath $wrangler)) {
    throw '먼저 worker 폴더에서 npm ci를 실행해 주세요.'
}
if (!(Test-Path -LiteralPath $secretPath)) {
    Write-Host 'MEME LAB AI · Gemini 로컬 연결'
    Write-Host '결제 미연결 프로젝트이며 이 모델의 무료 일일 한도가 2회 이상인지 확인하세요.'
    Write-Host '이 앱의 첫 연결 한도는 하루 1회입니다. 취소하려면 Ctrl+C를 누르세요.'
    $secure = Read-Host 'Gemini API 키를 붙여넣고 Enter (입력 숨김)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim()
        if (!$key -or $key.Contains("`n") -or $key.Contains("`r")) {
            throw '키를 한 줄로 입력해 주세요.'
        }
        $content = 'GEMINI_API_KEY=' + (ConvertTo-Json -InputObject $key -Compress) + "`nGLOBAL_DAILY_LIMIT=1`n"
        $file = [IO.File]::Open($secretPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try {
            $bytes = [Text.Encoding]::UTF8.GetBytes($content)
            $file.Write($bytes, 0, $bytes.Length)
        } finally {
            $file.Dispose()
            if ($null -ne $bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
        }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $secure.Dispose()
        Remove-Variable key,content -ErrorAction SilentlyContinue
    }
}
Set-Location -LiteralPath $workerDir
Write-Host '로컬 Worker를 시작합니다. 웹앱을 새로고침한 뒤 첫 밈을 생성하세요.'
& $wrangler dev --local --ip 127.0.0.1 --port 8787 --log-level warn
exit $LASTEXITCODE

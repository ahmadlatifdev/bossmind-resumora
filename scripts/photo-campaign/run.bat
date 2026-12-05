@echo off
setlocal
if not "%2"=="" goto invalid_arguments
if "%1"=="" goto prepare_live
if "%~1"=="--dry-run" goto prepare_dry
goto invalid_arguments

:prepare_live
set "PHOTO_CAMPAIGN_DRY_RUN=0"
goto prepare

:prepare_dry
set "PHOTO_CAMPAIGN_DRY_RUN=1"

:prepare
cd /d "D:\BossMind\bossmind-resumora" || exit /b 1
if not exist "artifacts\photo-campaign" mkdir "artifacts\photo-campaign"
if not exist "artifacts\photo-campaign" exit /b 1
if "%PHOTO_CAMPAIGN_DRY_RUN%"=="1" goto execute_dry
"C:\Program Files\nodejs\node.exe" "D:\BossMind\bossmind-resumora\scripts\photo-campaign\runner.mjs" >> "artifacts\photo-campaign\run.log" 2>&1
exit /b %ERRORLEVEL%

:execute_dry
"C:\Program Files\nodejs\node.exe" "D:\BossMind\bossmind-resumora\scripts\photo-campaign\runner.mjs" --dry-run >> "artifacts\photo-campaign\run.log" 2>&1
exit /b %ERRORLEVEL%

:invalid_arguments
echo Usage: run.bat [--dry-run] 1>&2
exit /b 64


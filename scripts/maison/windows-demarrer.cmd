@echo off
rem Lance MyPinMap (utilise par la tache planifiee "MyPinMap").
rem Pour copier les sauvegardes ailleurs, decommentez et adaptez la ligne BACKUP_COPY_DIR.
cd /d "%~dp0..\.."
set PORT=3000
set HOST=127.0.0.1
rem set BACKUP_COPY_DIR=C:\Users\VOTRE_NOM\OneDrive\Sauvegardes MyPinMap
if not exist data mkdir data
set NODE_EXE=%~1
if "%NODE_EXE%"=="" set NODE_EXE=node
"%NODE_EXE%" server\index.js >> data\serveur.log 2>&1

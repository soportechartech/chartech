' Inicia el servidor de CharTech sin ventana (lo usa el inicio automatico)
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.Run "cmd /c """ & dir & "\servidor.bat""", 0, False

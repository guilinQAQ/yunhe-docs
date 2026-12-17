; 云合文档 Windows 安装器自定义初始化。
; 默认按用户安装时，%LOCALAPPDATA% 可能包含中文用户名；Electron 在某些 Windows
; 版本上无法从含中文的可执行文件完整路径启动，因此默认安装到纯英文公共路径。
; 已有安装（注册表中有 InstallLocation）或用户手动选择了目录时保持原路径。
!macro customInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $0 == ""
    StrCpy $INSTDIR "C:\Users\Public\YunheDocs"
  ${EndIf}
!macroend

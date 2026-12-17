"""Kein Aufruf echter Desktopprogramme."""
import ctypes
from datetime import date
import os
from pathlib import Path
import stat
import tempfile
import sys
import unittest
from unittest.mock import patch, Mock
sys.path.insert(0,str(Path(__file__).parent.parent / "Signatur"))
import boreum
PDF=b"%PDF-1.7\nFake\x00\n%%EOF"
ACTION="DATA Boreum - Signieren"


class Boreum(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.jobs=self.root/'Signaturauftraege'
        self.pop=patch.object(boreum.subprocess,"Popen")
        self.launch=self.pop.start()
        self.addCleanup(self.pop.stop)

    def test_isolation(self):
        a,b=[boreum.handoff(PDF,self.root) for _ in range(2)]
        self.assertNotEqual(a,b)
        self.assertEqual(self.launch.call_count,2)
        for i,k in enumerate([a,b]):
            self.assertRegex(k["folder"],r"^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-f0-9]{32}$")
            self.assertFalse(k['started'])
            f=self.jobs/k["folder"]
            doc=f/"Rechnung-UNSIGNIERT.pdf"
            self.assertEqual(doc.read_bytes(),PDF)
            self.assertEqual(stat.S_IMODE(doc.stat().st_mode),0o600)
            self.assertEqual(stat.S_IMODE(f.stat().st_mode),0o700)
            call=self.launch.call_args_list[i]
            self.assertFalse(call.kwargs["shell"])
            self.assertEqual(call.args[0],["/usr/bin/xdg-open",str(f)])
        self.assertEqual(stat.S_IMODE(self.jobs.stat().st_mode),0o700)

    def test_reject_bad_inputs(self):
        for path in [Path('subfolder'), self.root/'..'/'outside']:
            with self.assertRaises(ValueError): boreum.handoff(PDF,path)
        for raw in [b" ",b"other",'%PDF-1.7',None]:
            with self.assertRaises(ValueError): boreum.handoff(raw,self.root)
        self.assertFalse(self.launch.called)

    def test_reject_redirects(self):
        alt=self.root/'other';alt.mkdir()
        link=self.root/'linked';link.symlink_to(alt,target_is_directory=True)
        for target in [link,link/'nested']:
            with self.assertRaises(ValueError):boreum.handoff(PDF,target)
        self.jobs.symlink_to(alt,target_is_directory=True)
        with self.assertRaises(ValueError):boreum.handoff(PDF,self.root)
        self.assertFalse(self.launch.called)
        self.assertEqual(list(alt.iterdir()),[])

    def test_junction(self):
        p=Mock();p.is_absolute.return_value=True;p.parts=[];p.parents=[]
        st=p.lstat.return_value;st.st_mode=stat.S_IFDIR;st.st_file_attributes=stat.FILE_ATTRIBUTE_REPARSE_POINT
        with self.assertRaises(ValueError): boreum._check_path(p)

    def test_insecure_root(self):
        self.jobs.mkdir(); self.jobs.chmod(0o777)
        with self.assertRaises(ValueError): boreum.handoff(PDF,self.root)
        self.assertFalse(self.launch.called)

    def test_previous_job_preserved(self):
        with patch.object(boreum.secrets,'token_hex',return_value='11'):
            ans=boreum.handoff(PDF,self.root)
            doc=self.jobs/ans['folder']/'Rechnung-UNSIGNIERT.pdf'
            with self.assertRaises(FileExistsError):boreum.handoff(PDF+b'2',self.root)
            self.assertEqual(doc.read_bytes(),PDF)

    def test_missing_viewer(self):
        self.launch.side_effect=FileNotFoundError()
        ans=boreum.handoff(PDF,self.root)
        self.assertFalse(ans['started'])
        self.assertTrue((self.jobs/ans['folder']/'Rechnung-UNSIGNIERT.pdf').exists())

    def test_windows_verb(self):
        for names,expected in [([],False),(['Signieren'],False),(['DATA Boreum - Verschlüsseln'],False),
                               (['DATA Boreum - Signieren EXTRA'],False),
                               ([ACTION,ACTION],False),([ACTION,'other'],True)]:
            pc=Mock()
            client=Mock()
            verbs=[Mock(Name=n) for n in names]
            item=client.Dispatch.return_value.NameSpace.return_value.ParseName.return_value
            item.Verbs.return_value=verbs
            with patch.dict(sys.modules,{'pythoncom':pc,'win32com':Mock(),'win32com.client':client}):
                ok=boreum._windows_sign(self.root/'Rechnung-UNSIGNIERT.pdf')
            self.assertEqual(ok,expected,names)
            self.assertEqual(sum(v.DoIt.call_count for v in verbs),int(expected))
            pc.CoUninitialize.assert_called_once()
            client.Dispatch.assert_called_once_with("Shell.Application")
            client.Dispatch.return_value.NameSpace.assert_called_once_with(str(self.root))
            client.Dispatch.return_value.NameSpace.return_value.ParseName.assert_called_once_with('Rechnung-UNSIGNIERT.pdf')

    def test_no_pywin32(self):
        with patch.dict(sys.modules,{'pythoncom':None}):
            self.assertFalse(boreum._windows_sign(self.root/'Rechnung-UNSIGNIERT.pdf'))

    def test_windows_handoff(self):
        for clicked in [True,False]:
            with patch.object(boreum.sys,"platform","win32"),patch.object(boreum,'_windows_folder'),patch.object(boreum,'_windows_sign',return_value=clicked) as run,patch.object(boreum,'_show_folder') as op:
                ans=boreum.handoff(PDF,self.root)
                folder=self.jobs/ans["folder"]
                self.assertEqual(ans['started'],clicked)
                run.assert_called_once_with(folder/'Rechnung-UNSIGNIERT.pdf')
                if clicked:op.assert_not_called()
                else:op.assert_called_once_with(folder)

    def test_windows_requires_python_with_private_folder_permissions(self):
        from pathlib import PureWindowsPath
        for version in [(3, 10, 14), (3, 11, 9), (3, 12, 3)]:
            with self.subTest(version=version), patch.object(boreum.sys, "version_info", version):
                with self.assertRaisesRegex(ValueError, "Python-Version"):
                    boreum._windows_folder(PureWindowsPath(r'C:\folder'))

    # Die simulierten Laufwerke unabhängig von der Python-Version des Testsystems prüfen.
    @patch.object(boreum.sys, "version_info", (3, 12, 4))
    def test_unsafe_windows_paths(self):
        from pathlib import PureWindowsPath
        m=Mock();m.GetDriveTypeW.return_value=4
        with patch.object(ctypes,"WinDLL",return_value=m,create=True):
            for p in (r'\\host\share\folder',r'Z:\folder'):
                with self.assertRaises(ValueError):boreum._windows_folder(PureWindowsPath(p))
            m.GetDriveTypeW.return_value=3
            with self.assertRaises(ValueError):boreum._windows_folder(PureWindowsPath(r'C:\folder'))
            def info(*args):
                args[5]._obj.value=8
                return True
            m.GetVolumeInformationW.side_effect=info
            boreum._windows_folder(PureWindowsPath(r'C:\folder'))

if __name__=="__main__":unittest.main(verbosity=2)

import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('checker', ROOT / 'scripts/check_template.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


class TemplateChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for path in ['README.md', 'README.en.md', 'src', 'AGENTS.md', 'LICENSE', 'template.config.json', 'specs', 'public', 'fixtures', '.agents']:
            src, dst = ROOT / path, self.root / path
            shutil.copytree(src, dst) if src.is_dir() else shutil.copy2(src, dst)

    def write_config(self, **values):
        p = self.root / 'template.config.json'
        config = json.loads(p.read_text())
        config.update(values)
        p.write_text(json.dumps(config))

    def initialize(self, owner='cell'):
        self.write_config(stage='project', owner=owner, project={'name': 'Origami Lab', 'summary': 'Local notes'})

    def test_author_content_and_links_match_in_both_languages(self):
        def creator(text):
            return text.split('<!-- bip:creator:start -->')[1].split('<!-- bip:creator:end -->')[0]
        chinese = (self.root / 'README.md').read_text()
        english = (self.root / 'README.en.md').read_text()
        self.assertEqual(creator(chinese), creator(english))
        self.assertIn('(README.en.md)', chinese)
        self.assertIn('(README.md)', english)
        for doc in (chinese, english):
            self.assertIn('https://zaowujuzhen.com/about', doc)
            self.assertIn('https://zaowujuzhen.com/prime?plan=monthly&discount=GITHUB', doc)
            for image in json.loads((self.root / 'template.config.json').read_text())['cell']['assets']:
                self.assertIn('src="' + image + '"', creator(doc))

    def test_initialized_repository_passes(self):
        self.assertEqual(checker.check(self.root), [])
        self.assertEqual(checker.check(self.root, True), [])

    def test_initialized_cell_project_passes(self):
        self.initialize()
        self.assertEqual(checker.check(self.root, True), [])

    def test_custom_author_can_replace_assets(self):
        self.initialize('custom')
        # Keep project downloads when replacing just the creator assets.
        for directory in ['sponsor', 'wetouch']:
            shutil.rmtree(self.root / 'public' / directory)
        p = self.root / 'README.md'
        s = p.read_text(); a=s.index('<!-- bip:creator:start -->'); b=s.index('<!-- bip:creator:end -->')
        p.write_text(s[:a]+'<!-- bip:creator:start -->\n## Author\nA different maker\n'+s[b:])
        self.assertEqual(checker.check(self.root, True), [])

    def test_owner_flag_alone_does_not_replace_author(self):
        self.initialize('custom')
        self.assertTrue(any('Custom author still references' in e for e in checker.check(self.root, True)))

    def test_accidental_qr_change_fails(self):
        (self.root / 'public/wetouch/wechat.webp').write_bytes(b'wrong image')
        self.assertTrue(any('Author asset changed' in e for e in checker.check(self.root)))

    def test_removed_author_section_fails(self):
        p=self.root/'README.md';s=p.read_text();a=s.index('<!-- bip:creator:start -->');b=s.index('<!-- bip:creator:end -->')
        p.write_text(s[:a]+s[b:])
        self.assertTrue(any('creator markers' in e for e in checker.check(self.root)))

    def test_missing_local_image_fails(self):
        (self.root/'public/wetouch/wechat-official.webp').unlink()
        self.assertTrue(any('Broken local link' in e for e in checker.check(self.root)))

    def test_placeholder_fails_in_project(self):
        self.initialize();p=self.root/'specs/VISION.md';p.write_text(p.read_text()+'\n{{PROJECT_NAME}}')
        self.assertTrue(any('placeholder' in e for e in checker.check(self.root, True)))

    def test_license_loss_fails(self):
        (self.root/'LICENSE').write_text('My license')
        self.assertTrue(any('MIT' in e for e in checker.check(self.root)))

    def test_paths_cannot_escape_repository(self):
        p=self.root/'README.md';p.write_text(p.read_text()+'\n[bad](../outside.md)')
        self.assertTrue(any('escapes repo' in e for e in checker.check(self.root)))

    def test_invalid_config_reports_error(self):
        (self.root/'template.config.json').write_text('[]')
        self.assertTrue(checker.check(self.root))


if __name__ == '__main__':
    unittest.main()

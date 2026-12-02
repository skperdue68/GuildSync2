import importlib.util
import unittest
from pathlib import Path

spec=importlib.util.spec_from_file_location('query',Path(__file__).with_name('latest-published-release.py'))
query=importlib.util.module_from_spec(spec)
spec.loader.exec_module(query)

class ReleaseQueryTests(unittest.TestCase):
    def test_all_pages_and_publication_date_include_old_draft_published_today(self):
        pages=[[{'tag_name':'v1.3.6','draft':False,'published_at':'2026-10-07T10:00:00Z'}],
               [{'tag_name':'v1.2.8','draft':False,'published_at':'2026-10-07T11:00:00Z'},
                {'tag_name':'v9.0.0','draft':True,'published_at':None}]]
        self.assertEqual(query.latest_tag(pages),'v1.2.8')
    def test_beta_and_marked_prerelease_tags_are_skipped(self):
        pages=[[{'tag_name':'v1.4.0','draft':False,'published_at':'2026-10-07T10:00:00Z'},
                {'tag_name':'v1.4.1-beta.2','draft':False,'published_at':'2026-10-08T10:00:00Z'}],
               [{'tag_name':'v1.5.0','draft':False,'prerelease':True,'published_at':'2026-10-09T10:00:00Z'}]]
        self.assertEqual(query.latest_tag(pages),'v1.4.0','the newest stable release stays latest')
    def test_beta_without_a_publication_date_is_skipped(self):
        pages=[[{'tag_name':'v1.4.0','draft':False,'published_at':'2026-10-07T10:00:00Z'},
                {'tag_name':'v1.4.1-BETA','draft':False}]]
        self.assertEqual(query.latest_tag(pages),'v1.4.0')
    def test_empty_or_invalid_response_fails(self):
        for response in [[],[[]],{},[[{'tag_name':'v1.0.0','draft':False,'published_at':None}]]]:
            with self.assertRaises(ValueError):query.latest_tag(response)

if __name__=='__main__':unittest.main()


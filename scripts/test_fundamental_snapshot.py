import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from build_fundamental_snapshot import classify, parse_row, collect, merge, allowed

NOW=datetime(2026,12,2,2,0,0,tzinfo=timezone.utc)
ROW={'secCode':'300308','secName':'测试证券','announcementTitle':'2026年第三季度报告','adjunctUrl':'finalpage/2026-10-30/1234567890.PDF','announcementTime':1793318400000}
class CollectorTest(unittest.TestCase):
 def test_classification(self):
  self.assertEqual(classify('2026年第三季度报告'),('report','2026-09-30'))
  self.assertEqual(classify('关于2026年三季度报告的更正公告'),('revision','2026-09-30'))
  self.assertEqual(classify('关于撤回2026年三季度报告的公告'),('withdrawal','2026-09-30'))
  self.assertEqual(classify('关于签订重大合同的公告')[0],'order')
  self.assertEqual(classify('关于召开2026年第三季度报告业绩说明会的公告')[0],'notice')
 def test_row_identity_and_date(self):
  v=parse_row(ROW,'300308',NOW)
  self.assertEqual(v['id'],'1234567890')
  self.assertEqual(v['origin'],'collected')
  self.assertNotIn('metrics',v)
  with self.assertRaises(ValueError):parse_row(ROW,'300502',NOW)
  with self.assertRaises(ValueError):parse_row({**ROW,'adjunctUrl':'https://evil.example/report.pdf'},'300308',NOW)
  with self.assertRaises(ValueError):parse_row({**ROW,'adjunctUrl':'finalpage/2026-12-03/1234567890.PDF'},'300308',NOW)
 def test_pagination_completeness(self):
  other={**ROW,'adjunctUrl':'finalpage/2026-11-30/1234567891.PDF','announcementTitle':'财务报告更正公告'}
  def loader(p):return {'announcements':[ROW if p['pageNum']==1 else other],'totalAnnouncement':2,'hasMore':p['pageNum']==1}
  rows=collect('300308','9900022016','2026-10-30',['1234567890'],NOW,loader=loader,delay=lambda _:None)
  self.assertEqual(len(rows),2)
  for response in [{'announcements':[ROW],'totalAnnouncement':2,'hasMore':False},{'announcements':[ROW],'totalAnnouncement':1,'hasMore':False}]:
   with self.assertRaises(ValueError):collect('300308','9900022016','2026-10-30',['missing'],NOW,loader=lambda _:response,delay=lambda _:None)
 def test_merge_retains_first_capture_and_conflicting_facts(self):
  a=parse_row(ROW,'300308',NOW)
  self.assertEqual(merge([a],[{**a,'fetchedAt':'2026-12-03T01:00:00+00:00'}]),[a])
  self.assertEqual(len(merge([a],[{**a,'title':'更正后的标题'}])),2)
 def test_robots_denial(self):
  with patch('build_fundamental_snapshot.request',return_value='User-agent: *\nDisallow: /new/'):
   with self.assertRaises(PermissionError):allowed()
if __name__=='__main__':unittest.main()

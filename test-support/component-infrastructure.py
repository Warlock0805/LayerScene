"""使用隔离目录和本地 PNG 核对调用预留、超时回执及补充策略。"""
import base64
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized'))
from scripts import component_identity as ci, execution_ops as ops, result_receipt as rr
from scripts import two_stage_workflow as t, workflow_guard as g, workflow_ops


class InfrastructureTests(unittest.TestCase):
    def initialize(self, legacy=False):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        self.output = root / 'out'
        self.source = Path(__file__).resolve().parents[1] / 'test/fixtures/panel.png'
        listing = root / 'list.md'
        ids = [f'C{i:02}' for i in range(1, 7)]
        listing.write_text('| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n' +
                           '\n'.join(f'| {cid} | 按钮 | 圆形按钮，排除文字 | 透明PNG | button{i} |'
                                     for i, cid in enumerate(ids, 1)), encoding='utf-8')
        identities = {}
        for cid in ids:
            ref = ci.make_reference(self.source, root / (cid + '.png'), [0, 0, 8, 8])
            ref.update(observation=dict(status='observed', location='夹具左上角区域', reference_sha256=ref['reference_sha256']),
                       visual_spec={k: '受控原图观察区域 · ' + k for k in ('subject','geometry','appearance','details','exclusions','completion','effects')},
                       effects_kind='none')
            identities[cid] = ref
        receipt = g.build_confirmation_receipt([(listing, 1)], evidence_ref='离线测试，仅记录预留')
        lock = t.initialize(self.source, listing, self.output, receipt=receipt, owner='qa', run_id='initial',
                            call_limit=6, phase_call_limits={'direct':1, 'solid':1, 'alpha':1},
                            identity_specs=identities, infrastructure_failure_limit=None if legacy else 5,
                            fallback_specs={cid: dict(background='black', reason='受控浅色边框使用黑底') for cid in ids})
        self.kw = dict(owner='qa', run_id='initial', fencing_token=lock['fencing_token'])

    def call(self):
        request = ops.advance(self.output, **self.kw)['prepared']
        return {k: request[k] for k in ('component_id', 'phase', 'attempt_id')}

    def receive(self, request):
        data = self.source.read_bytes()
        response = {'image_url':'data:image/png;base64,' + base64.b64encode(data).decode()}
        raw = self.output.parent / 'raw.json'
        raw.write_text(json.dumps(response), encoding='utf-8')
        return ops.accept_return(self.output, **self.kw, **request, forwarded=True, result_json_path=raw,
                                 expected_result_fingerprint=rr.result_fingerprint(response),
                                 expected_image_sha256=g.sha256_file(self.source))

    def reopen(self):
        result = workflow_ops.resume(self.output, owner='qa', run_id='reopened')
        self.kw.update(run_id='reopened', fencing_token=result['parent_lock']['fencing_token'])
        return result['summary']

    def test_mixed_failures_and_late_receipt(self):
        self.initialize()
        for index in range(1, 6):
            if index == 5:
                ctx = t.reserve(self.output, **self.kw)
                aid = ctx['progress']['components'][0]['attempt_id']
                late = dict(component_id='C05', phase='direct', attempt_id=aid)
                t.claim_dispatch(self.output, 'C05', 'direct', aid, dispatch_token=ctx['dispatch_token'], **self.kw)
                g.defer_timeout_and_persist(ctx['path'], ctx['progress'], 'C01', elapsed_seconds=300, **ctx['lock'])
            else:
                request = self.call()
                self.assertEqual(request['component_id'], f'C{index:02}')
                self.assertEqual(t.status(self.output)['next']['state'], 'call_reserved')
                with self.assertRaises(g.GuardError):
                    ops.defer_infrastructure(self.output, **request, **self.kw, kind='service_error', observed_error='   ')
                ops.defer_infrastructure(self.output, **request, **self.kw, kind='service_error', observed_error='503')
            state = t.status(self.output)
            self.assertEqual((state['reserved_calls'], state['consecutive_infrastructure_failures']), (index, index))
            self.assertEqual(state['circuit_open'], index == 5)
        self.assertEqual(ops.advance(self.output, **self.kw)['boundary'], 'reconcile')
        with patch('time.time', return_value=time.time()+1900):
            self.assertTrue(self.reopen()['circuit_open'])
            with self.assertRaises(g.GuardError):
                self.receive(dict(late, attempt_id=request['attempt_id']))
            for _ in range(2):
                self.assertEqual(self.receive(late)['state'], 'saved')
            state = t.status(self.output)
            self.assertFalse(state['circuit_open'])
            self.assertEqual(state['consecutive_infrastructure_failures'], 0)
            self.assertEqual(state['reserved_calls'], 5)
            self.assertEqual(state['call_evidence']['recorded_return_receipts'], 1)
            self.assertEqual(len(state['blocked']), 4)

    def test_frozen_policy(self):
        self.initialize(legacy=True)
        request = self.call()
        path = self.output / 'two-stage-contract.json'
        original = path.read_bytes()
        contract = json.loads(original)
        change = dict(**request, contract_sha256=contract['contract_sha256'], reservation_sequence=1,
                      confirmation_id=contract['confirmation_receipt']['confirmation_id'], kind='connection_error',
                      observed_error='connection failed', evidence_ref='offline-001', authorization='离线夹具确认')
        with self.assertRaises(g.GuardError):
            t.adopt_infrastructure_policy(self.output, **change)
        with patch('time.time', return_value=time.time()+1900):
            with self.assertRaises(g.GuardError):
                t.adopt_infrastructure_policy(self.output, **dict(change, confirmation_id='wrong'))
            self.assertEqual(t.status(self.output)['next']['component_id'], 'C01')
            state = t.adopt_infrastructure_policy(self.output, **change)
            self.assertEqual(state['next']['component_id'], 'C02')
            self.assertEqual(state['blocked'][0]['attempt_id'], request['attempt_id'])
            self.assertEqual(self.reopen()['consecutive_infrastructure_failures'], 1)
            self.assertEqual(self.receive(request)['state'], 'saved')
            state = t.status(self.output)
            self.assertEqual((state['reserved_calls'], state['consecutive_infrastructure_failures']), (1, 0))
            self.assertEqual(path.read_bytes(), original)
            policy = self.output / t.POLICY_FILE
            policy.write_text('{}', encoding='utf-8')
            with self.assertRaises(g.GuardError):
                t.status(self.output)


if __name__ == '__main__':
    unittest.main()

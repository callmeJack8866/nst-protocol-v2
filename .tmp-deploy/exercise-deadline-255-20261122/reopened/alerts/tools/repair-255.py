import argparse, json, sqlite3
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('database')
parser.add_argument('evidence')
args = parser.parse_args()
e = json.loads(Path(args.evidence).read_text(encoding='utf-8'))
assert e['verified'] and e['writes'] == 0 and e['chainId'] == 97 and e['orderId'] == 255
assert e['actualDeadline'] == e['buyerExerciseAt'] + e['window'] < e['legacyDeadline']
db = sqlite3.connect(args.database, timeout=10)
db.row_factory = sqlite3.Row
def outbox():
    return [tuple(row) for row in db.execute('SELECT * FROM Outbox WHERE taskId=? ORDER BY id', (e['taskId'],))]
with db:
    db.execute('BEGIN IMMEDIATE')
    task = db.execute('SELECT * FROM Task WHERE id=?', (e['taskId'],)).fetchone()
    assert task and task['snapshotId'] == f"97:{e['contract']}:255" and task['sourceEventId'] == e['sourceEventId']
    assert task['kind'] == 'exercise' and task['state'] == 'completed'
    source = db.execute('SELECT * FROM ChainEvent WHERE id=? AND canonical=1', (task['sourceEventId'],)).fetchone()
    assert source and source['snapshotId'] == task['snapshotId'] and source['blockHash'] == e['blockHash'] and source['blockNumber'] == e['blockNumber']
    prev = json.loads(source['data'])
    assert prev['exerciseRequested'] and prev['status'] == 5 and prev['observedAt'] == e['buyerExerciseAt']
    payload = json.loads(task['payload'])
    assert payload['orderId'] == 255 and payload['title'] == '买方行权申请已提交'
    old = outbox()
    if payload.get('deadlineType') == 'seller_exercise_feed':
        assert payload['deadline'] == e['actualDeadline'] and payload['exerciseRequestAt'] == e['buyerExerciseAt']
        changed = 0
    else:
        assert payload['deadline'] == e['legacyDeadline'] and task['deadline'] == e['legacyDeadline'] * 1000
        payload.update(deadlineType='seller_exercise_feed', exerciseRequestAt=e['buyerExerciseAt'], deadline=e['actualDeadline'])
        changed = db.execute('UPDATE Task SET payload=?,deadline=?,startedAt=?,remindAt=NULL WHERE id=? AND state=\'completed\'',
            (json.dumps(payload, ensure_ascii=False), e['actualDeadline']*1000, e['buyerExerciseAt']*1000, e['taskId'])).rowcount
        assert changed == 1
    assert outbox() == old
print(json.dumps({'orderId':255,'correctedRows':changed,'actualDeadline':e['actualDeadline'],'state':'completed','unchangedDeliveries':len(old),'realMessagesResent':0},ensure_ascii=True))
db.close()

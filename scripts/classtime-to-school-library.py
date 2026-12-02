#!/usr/bin/env python3
"""Convert a Classtime export workbook (one tab per quiz) into School Library records.

Usage:  python scripts/classtime-to-school-library.py <export.xlsx> <out.json>

Needs `pip install openpyxl`. Writes JSON shaped for b3Quiz/library (an object keyed by
quiz id). It reads the file only; nothing is sent anywhere. The workbook must NOT be
committed to the repository (the repo is public).

Tab layout: A1 title ("B6 ET1 Shoroshim Week 3"), A2 "Total points: N | Questions: M",
row 4 headers, data from row 5 to the first blank row.
Columns: A Q#, B Type (Free Text / Multiple Choice / Matching), C Hebrew, D Correct Answer,
E-H Options A-D (multiple choice only), I Points.

How each type is stored (Weekly Quiz has no Free Text / Matching type, so the existing ones are used):
  Free Text       -> "gap" typed, one blank:   `<Hebrew> = ___`, the answer string is kept WHOLE
                     (meanings: true = a student typing ANY listed meaning gets full credit, one letter off gets half). It is ONE answer
  Multiple Choice -> "mc"
  Matching        -> "gap" dropdown, one blank per word, all translations in the drop-down
A "[no answer in Classtime]" answer keeps the question but sets needsAnswer: true, and the
School Library will not give such a quiz to a class until a teacher supplies the answer.
"""
import json, re, sys, time
import openpyxl

NO_ANSWER = 'no answer in classtime'
SUBJECTS = {'shoroshim': 'Shorashim', 'shorashim': 'Shorashim'}


def clean(v):
    return '' if v is None else re.sub(r'\s+', ' ', str(v)).strip()


def is_missing(a):
    return (not a) or NO_ANSWER in a.lower()


def num(v):
    try:
        f = float(v)
        return int(f) if f == int(f) else round(f, 2)
    except (TypeError, ValueError):
        return 0


def parse_title(a1):
    m = re.match(r'^\s*(B\d+|G\d+)\s+(\S+)\s+(.+?)\s+(?:Week|Wk)\s+(\d+)\s*$', clean(a1), re.I)
    if not m:
        raise ValueError('Cannot read grade/class/subject/week from A1: %r' % a1)
    grade, cls, subject, week = m.group(1).upper(), m.group(2).upper(), m.group(3), int(m.group(4))
    return grade, cls, SUBJECTS.get(subject.lower(), subject), week


def mc_question(row, skill):
    word, ans = clean(row[2]), clean(row[3])
    choices = [clean(c) for c in row[4:8] if clean(c)]
    q = {'q': 'What does %s mean?' % word, 'choices': choices, 'skillType': skill, 'points': num(row[8])}
    if is_missing(ans) or ans not in choices:
        q['correctIndex'] = 0
        q['needsAnswer'] = True
    else:
        q['correctIndex'] = choices.index(ans)
    return q


def free_question(row, skill):
    word, ans = clean(row[2]), clean(row[3])
    missing = is_missing(ans)
    return {'type': 'gap', 'q': 'Type the meaning of this Hebrew word.', 'text': '%s = ___' % word,
            'gapMode': 'typed', 'meanings': True, 'answers': [['' if missing else ans]], 'skillType': skill,
            'points': num(row[8]), **({'needsAnswer': True} if missing else {})}


def matching_question(rows, skill):
    words = [clean(r[2]) for r in rows]
    answers = [clean(r[3]) for r in rows]
    missing = any(is_missing(a) for a in answers)
    options, seen = [], set()
    for a in answers:
        if not is_missing(a) and a not in seen:
            seen.add(a); options.append(a)
    q = {'type': 'gap', 'q': 'Match the word with the correct translation',
         'text': '   •   '.join('%s ___' % w for w in words), 'gapMode': 'dropdown',
         'answers': [[('' if is_missing(a) else a)] for a in answers],
         'options': options, 'skillType': skill, 'points': num(rows[0][8])}
    if missing:
        q['needsAnswer'] = True
    return q


def convert(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    out, problems = {}, []
    now = int(time.time() * 1000)
    for ws in wb.worksheets:
        grade, cls, subject, week = parse_title(ws['A1'].value)
        m = re.search(r'Total points:\s*([\d.]+)\s*\|\s*Questions:\s*(\d+)', clean(ws['A2'].value))
        want_points, want_q = (float(m.group(1)), int(m.group(2))) if m else (None, None)
        groups, order, r = {}, [], 5
        while True:
            row = [ws.cell(r, c).value for c in range(1, 10)]
            if all(clean(v) == '' for v in row):
                break
            key = num(row[0])
            if key not in groups:
                groups[key] = []; order.append(key)
            groups[key].append(row)
            r += 1
        skill = 'shorashim'
        questions = []
        for key in order:
            rows = groups[key]
            kind = clean(rows[0][1]).lower()
            if kind == 'multiple choice':
                questions.append(mc_question(rows[0], skill))
            elif kind == 'free text':
                questions.append(free_question(rows[0], skill))
            elif kind == 'matching':
                questions.append(matching_question(rows, skill))
            else:
                problems.append('%s: Q%s has unknown type %r' % (ws.title, key, kind))
        total = sum(q['points'] for q in questions)
        if want_points is not None and abs(total - want_points) > 1e-9:
            problems.append('%s: points add to %s but A2 says %s' % (ws.title, total, want_points))
        if want_q is not None and len(questions) != want_q:
            problems.append('%s: %d questions but A2 says %d' % (ws.title, len(questions), want_q))
        qid = 'b6-%s-%s-wk%02d' % (cls.lower(), subject.lower(), week)
        out[qid] = {
            'title': '%s %s %s – Week %d' % (grade, cls, subject, week),
            'grade': grade, 'classTag': cls, 'subject': subject, 'week': week, 'skillType': skill,
            'sourceLabel': 'Classtime export', 'questions': questions,
            'questionCount': len(questions), 'totalPoints': total,
            'needsAnswerCount': sum(1 for q in questions if q.get('needsAnswer')),
            'addedByUid': 'import', 'addedByName': 'Imported from Classtime', 'createdAt': now, 'updatedAt': now,
        }
    return out, problems


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    data, problems = convert(sys.argv[1])
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print('%d quizzes, %d questions, %d need an answer' % (
        len(data), sum(v['questionCount'] for v in data.values()), sum(v['needsAnswerCount'] for v in data.values())))
    for p in problems:
        print('PROBLEM:', p)
    sys.exit(1 if problems else 0)

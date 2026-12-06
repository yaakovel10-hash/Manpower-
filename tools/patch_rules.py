#!/usr/bin/env python3
"""Hardens firestore.rules in place (idempotent):
 1. isAdmin() also accepts the custom claim admin:true
 2. joining by invite link checks the link has not expired (unitTokens.exp)
 3. inline admin-email checks elsewhere go through isAdmin()
Prints what it changed. The email itself is never printed."""
import re, sys
p = sys.argv[1] if len(sys.argv) > 1 else "firestore.rules"
s = open(p, encoding="utf-8").read()
done = []

def body(src, name):
    m = re.search(r'function\s+' + name + r'\s*\(([^)]*)\)\s*\{', src)
    if not m: return None
    i = m.end(); d = 1
    while d and i < len(src):
        d += {'{': 1, '}': -1}.get(src[i], 0); i += 1
    return m, i  # match, index after closing brace

EMAIL = r'request\.auth\.token\.email\s*(==\s*"[^"]+"|in\s*\[[^\]]*\])(\s*&&\s*request\.auth\.token\.email_verified(\s*==\s*true)?)?'

# 1. admin claim
if "isAdminEmail" not in s:
    r = body(s, "isAdmin")
    if r:
        m, end = r
        s = s[:m.start()] + s[m.start():end].replace("isAdmin", "isAdminEmail", 1) + \
            "\n    function isAdmin() { return request.auth != null && (request.auth.token.get('admin', false) == true || isAdminEmail()); }" + s[end:]
        done.append("isAdmin: admin claim")
    else:
        # no isAdmin helper: build one from the first inline email check
        m = re.search(EMAIL, s)
        if m:
            fn = "\n    function isAdminEmail() { return request.auth != null && " + m.group(0) + "; }\n    function isAdmin() { return request.auth != null && (request.auth.token.get('admin', false) == true || isAdminEmail()); }\n"
            k = s.find("match /databases/{database}/documents {")
            k = s.find("{", k) + 1
            s = s[:k] + fn + s[k:]
            done.append("isAdmin: created with admin claim")

# 3. inline email checks -> isAdmin() (outside isAdminEmail itself)
r = body(s, "isAdminEmail")
if r:
    m, end = r
    head, fnb, tail = s[:m.start()], s[m.start():end], s[end:]
    n = len(re.findall(EMAIL, head)) + len(re.findall(EMAIL, tail))
    if n:
        head = re.sub(EMAIL, "isAdmin()", head); tail = re.sub(EMAIL, "isAdmin()", tail)
        s = head + fnb + tail; done.append("inline admin email checks -> isAdmin(): %d" % n)

# 2. invite expiry
r = body(s, "joinOk")
if r and "'exp'" not in s[r[0].start():r[1]]:
    m, end = r
    b = s[m.end():end - 1]
    u = re.search(r'unitTokens/\$\(([^)]+)\)', b)
    ret = re.search(r'return\s+(.*);(\s*)$', b, re.S)
    if u and ret:
        exp = "request.time.toMillis() < get(/databases/$(database)/documents/unitTokens/$(%s)).data.get('exp', 9999999999999)" % u.group(1)
        nb = b[:ret.start()] + "return (" + ret.group(1).strip() + ") && " + exp + ";" + ret.group(2)
        s = s[:m.end()] + nb + s[end - 1:]
        done.append("joinOk: invite link expiry")
    else:
        print("!! joinOk found but its shape is unexpected; expiry not added")
elif not r:
    print("!! joinOk not found; expiry not added")

open(p, "w", encoding="utf-8").write(s)
print("\n".join(done) if done else "rules already up to date")

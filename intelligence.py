"""Deterministic SQL and document retrieval primitives (no model required)."""
from collections import Counter
import math
import re
import sqlite3
from typing import Any

OPERATIONS = {"count", "count_distinct", "total", "average", "min", "max", "group_top", "group_bottom", "group_summary"}
FUNCTIONS = {"total": "SUM", "average": "AVG", "min": "MIN", "max": "MAX"}

def identifier(name: str) -> str:
    if not name or len(name) > 250 or "\x00" in name:
        raise ValueError("Invalid column name")
    return '"' + name.replace('"', '""') + '"'

def compile_sql(plan: dict, numeric: list[str], categorical: list[str], dates: list[str], *, bound: bool=False) -> str:
    """Compile only validated aggregate plans; bound=True creates a parameterized query."""
    op, metric, group = plan.get("op"), plan.get("metric"), plan.get("group")
    if op not in OPERATIONS:
        raise ValueError("Unsupported operation")
    grouped, distinct = op.startswith("group_"), op == "count_distinct"
    rank = op in ("group_top", "group_bottom")
    aggregate, period, limit, filt = (plan.get(k) for k in ("aggregate","period","limit","filter"))
    if grouped or distinct:
        if group not in categorical + dates:
            raise ValueError("Unknown grouping field")
    elif group is not None:
        raise ValueError("Unexpected grouping field")
    if op == "count" or distinct:
        if metric is not None:
            raise ValueError("Unexpected measure")
    elif metric not in numeric:
        raise ValueError("Unknown or nonnumeric measure")
    if aggregate is not None and (not grouped or aggregate not in FUNCTIONS):
        raise ValueError("Unsupported group aggregation")
    if period is not None and (not (grouped or distinct) or period != "month" or group not in dates):
        raise ValueError("Unsupported time grouping")
    if limit is not None and (not rank or type(limit) is not int or not 1 <= limit <= 1000):
        raise ValueError("Invalid ranking limit")
    conditions = []
    if filt is not None:
        if not isinstance(filt,dict) or filt.get("column") not in categorical or filt.get("op") not in ("eq","neq"):
            raise ValueError("Unsupported filter")
        value = filt.get("value")
        if not isinstance(value,str) or not value or "\x00" in value or len(value)>10000:
            raise ValueError("Invalid filter value")
        literal = "?" if bound else "'" + value.replace("'", "''") + "'"
        conditions.append(identifier(filt["column"]) + (" = " if filt["op"]=="eq" else " <> ") + literal)
    def where():
        return " WHERE " + " AND ".join(conditions) if conditions else ""
    if op == "count":
        return "SELECT COUNT(*) AS value FROM dataset" + where() + ";"
    g = identifier(group) if group else ""
    if period == "month":
        g = f"SUBSTR({g}, 1, 7)"
    if distinct:
        return f"SELECT COUNT(DISTINCT {g}) AS value FROM dataset{where()};"
    m = identifier(metric)
    if grouped:
        conditions += [m+" IS NOT NULL", identifier(group)+" IS NOT NULL"]
        direction = "ASC" if op == "group_bottom" else "DESC"
        suffix = "" if op == "group_summary" else f" LIMIT {limit if limit is not None else 1}"
        order = "group_name ASC" if op == "group_summary" and group in dates else f"value {direction}, group_name ASC"
        return (f"SELECT {g} AS group_name, {FUNCTIONS[aggregate or 'total']}({m}) AS value\n"
                f"FROM dataset{where()}\nGROUP BY 1\n"
                f"ORDER BY {order}{suffix};")
    return f"SELECT {FUNCTIONS[op]}({m}) AS value FROM dataset{where()};"

def execute_dataset(plan: dict, numeric: list[str], categorical: list[str], dates: list[str], rows: list[dict]) -> dict:
    headers = numeric + categorical + dates
    if not headers or len(headers) > 100 or len(set(headers)) != len(headers):
        raise ValueError("Invalid dataset schema")
    if len(rows) > 50000 or len(rows)*len(headers) > 1000000:
        raise ValueError("SQL mode supports up to 1 million cells")
    if len(set(h.casefold() for h in headers)) != len(headers):
        raise ValueError("SQL column names must be unique ignoring case")
    sql = compile_sql(plan, numeric, categorical, dates)
    declarations = ",".join(f"{identifier(h)} {'REAL' if h in numeric else 'TEXT'}" for h in headers)
    def converted(r: dict, h: str) -> Any:
        v = r.get(h)
        if v is None or v == "":
            return None
        if h in numeric:
            if not isinstance(v, (int,float)) or not math.isfinite(v):
                raise ValueError("Numeric column contains a nonnumeric value")
            return float(v)
        return str(v)
    with sqlite3.connect(":memory:") as db:
        db.execute("CREATE TABLE dataset ("+declarations+")")
        db.executemany("INSERT INTO dataset VALUES ("+",".join("?" for _ in headers)+")",
                       (tuple(converted(r,h) for h in headers) for r in rows))
        # After loading sanitized in-memory rows, enforce a read-only query.
        db.execute("PRAGMA query_only=ON")
        cursor = db.execute(compile_sql(plan, numeric, categorical, dates, bound=True),
                            (plan["filter"]["value"],) if plan.get("filter") else ())
        return {"sql": sql, "columns": [c[0] for c in cursor.description],
                "rows": [list(r) for r in cursor.fetchall()], "record_count": len(rows)}

STOP = set("a an the is are was were of in on for to and or with by from be been it its as at that this what which when where why how does do did can could should would will tell me about".split())
def terms(text: str) -> list[str]:
    return ["return" if w in ("returns","returned","returning") else w for w in re.findall(r"[\w]+", text.lower(), flags=re.UNICODE) if len(w)>1 and w not in STOP]

def chunk_document(text: str, size: int = 120, overlap: int = 25) -> list[dict]:
    words = text.split()
    chunks = []
    for start in range(0, len(words), size-overlap):
        chunks.append({"id":f"S{len(chunks)+1}", "text":" ".join(words[start:start+size]), "word_start":start+1})
        if start+size >= len(words):
            break
    return chunks

def retrieve(text: str, question: str, k: int = 3) -> list[dict]:
    chunks = chunk_document(text)
    q = set(terms(question))
    if not q or not chunks:
        return []
    counters = [Counter(terms(c["text"])) for c in chunks]
    n = len(chunks)
    freq = {t:sum(t in c for c in counters) for t in q}
    avg = sum(sum(c.values()) for c in counters)/n or 1
    ranked = []
    for chunk, counts in zip(chunks, counters):
        length = sum(counts.values())
        score = 0.0
        for t in q:
            f = counts[t]
            if f:
                idf = math.log(1+(n-freq[t]+0.5)/(freq[t]+0.5))
                score += idf*(f*2.2)/(f+1.2*(0.25+0.75*length/avg))
        if score > 0:
            ranked.append({**chunk, "score":round(score,4)})
    return sorted(ranked,key=lambda c:(-c["score"],c["word_start"]))[:k]

def validate_grounded_answer(answer: dict, sources: list[dict]) -> dict:
    """Enforce evidence identifiers and abstention; semantic faithfulness still requires review."""
    if not isinstance(answer, dict):
        raise ValueError("Expected structured answer")
    text = answer.get("answer")
    citations = answer.get("citations")
    known = {s["id"] for s in sources}
    if not isinstance(text, str) or not text.strip() or len(text) > 5000:
        raise ValueError("Invalid answer")
    if not isinstance(citations,list) or any(not isinstance(c,str) or c not in known for c in citations):
        raise ValueError("Invalid citations")
    if not citations and answer.get("insufficient") is not True:
        raise ValueError("Evidence citation is required")
    if answer.get("insufficient") is True:
        return {"answer":"The retrieved passages do not provide enough evidence to answer confidently.","citations":[],"insufficient":True}
    return {"answer":text,"citations":list(dict.fromkeys(citations)),"insufficient":False}

def hybrid_retrieve(text: str, question: str, embeddings: list[list[float]], k: int=3) -> list[dict]:
    """Rank overlapping passages by reciprocal rank fusion of BM25 and cosine similarity.

    Embeddings contain question first, then one vector per chunk. Score is rank
    fusion, not a probability. A conservative cosine threshold is heuristic.
    """
    chunks=chunk_document(text)
    if len(embeddings)!=len(chunks)+1 or not chunks:
        raise ValueError("Embedding count mismatch")
    query=embeddings[0]
    if not query or len(query)>8192:
        raise ValueError("Invalid embedding dimension")
    def norm(v):
        if len(v)!=len(query) or not all(isinstance(x,(int,float)) and math.isfinite(x) for x in v):
            raise ValueError("Invalid embedding vector")
        n=math.sqrt(sum(x*x for x in v))
        if n==0: raise ValueError("Zero embedding vector")
        return n
    qnorm=norm(query)
    ranked_sem=[]
    for chunk,vector in zip(chunks,embeddings[1:]):
        score=sum(q*v for q,v in zip(query,vector))/(qnorm*norm(vector))
        if score>=0.35:
            ranked_sem.append((chunk["id"],score))
    ranked_sem.sort(key=lambda x:-x[1])
    lex=retrieve(text,question,k=len(chunks))
    fused={}
    for ranking in [[c["id"] for c in lex],[c[0] for c in ranked_sem]]:
        for rank,cid in enumerate(ranking,1):
            fused[cid]=fused.get(cid,0)+1/(20+rank)
    by_id={c["id"]:c for c in chunks}
    return [{**by_id[cid],"score":round(score,4)} for cid,score in sorted(fused.items(),key=lambda x:(-x[1],by_id[x[0]]["word_start"]))[:k]]

import { exec, execFile, execSync, spawn } from "node:child_process";
import * as cp from "node:child_process";
import express from "express";

const app = express();

app.get("/ping", (req, res) => {
  const host = req.query.host;
  // ruleid: express-request-to-child-process
  exec(`ping -c 1 ${host}`, (_err, out) => res.send(out));
});

app.post("/convert", (req, res) => {
  // ruleid: express-request-to-child-process
  const out = cp.execSync("convert " + req.body.file);
  res.send(out);
});

app.get("/grep", (req, res) => {
  // ruleid: express-request-to-child-process
  spawn(`grep ${req.params.term} /var/log/app.log`, [], { shell: true }).stdout.pipe(res);
});

app.get("/safe-ping", (req, res) => {
  const host = String(req.query.host);
  if (!/^[a-z0-9.-]{1,253}$/i.test(host)) {
    res.status(400).end();
    return;
  }
  // ok: express-request-to-child-process
  execFile("ping", ["-c", "1", host], (_err, out) => res.send(out));
});

app.get("/count", (req, res) => {
  const n = Number(req.query.n);
  // ok: express-request-to-child-process
  res.send(execSync(`seq ${n}`));
});

app.get("/static", (_req, res) => {
  // ok: express-request-to-child-process
  exec("uptime", (_err, out) => res.send(out));
});

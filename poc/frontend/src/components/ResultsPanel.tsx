"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiUrl, fetchJson } from "@/lib/api";
import { EventsFile } from "@/lib/types";
import Timeline from "./Timeline";
import { formatSec } from "@/lib/utils";

export default function ResultsPanel({
  annotatedVideo,
  eventsJson,
}: {
  annotatedVideo: string;
  eventsJson: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [events, setEvents] = useState<EventsFile | null>(null);
  const [duration, setDuration] = useState(0);
  const [t, setT] = useState(0);

  useEffect(() => {
    (async () => {
      const data = await fetchJson<EventsFile>(eventsJson);
      setEvents(data);
    })();
  }, [eventsJson]);

  const evList = events?.events ?? [];

  const kpis = useMemo(() => {
    const count = evList.length;
    const byType: Record<string, number> = {};
    for (const e of evList) {
      const typ = String(e.type ?? "event");
      byType[typ] = (byType[typ] || 0) + 1;
    }
    return { count, byType };
  }, [evList]);

  const onSeek = (sec: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = sec;
    setT(sec);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 glass rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Result</div>
            <div className="text-xs text-white/60">Annotated video + event markers</div>
          </div>
          <div className="text-xs text-white/60">
            Events: <span className="text-white">{kpis.count}</span>
          </div>
        </div>

        <div className="mt-3 rounded-xl overflow-hidden border border-white/10 bg-black">
          <video
            ref={videoRef}
            src={apiUrl(annotatedVideo)}
            controls
            className="w-full"
            onLoadedMetadata={(e) => setDuration((e.target as HTMLVideoElement).duration || 0)}
            onTimeUpdate={(e) => setT((e.target as HTMLVideoElement).currentTime || 0)}
          />
        </div>

        <div className="mt-4">
          <Timeline duration={duration} events={evList} currentTime={t} onSeek={onSeek} />
        </div>
      </div>

      <div className="glass rounded-2xl p-4">
        <div className="text-sm font-medium">Events</div>
        <div className="text-xs text-white/60">
          Click an event to seek the video.
        </div>

        <div className="mt-3 max-h-[520px] overflow-auto space-y-2 pr-1">
          {evList.length === 0 && (
            <div className="text-sm text-white/60">No events detected.</div>
          )}
          {evList.slice(0, 300).map((e, idx) => (
            <button
              key={idx}
              onClick={() => onSeek(typeof e.t === "number" ? e.t : 0)}
              className="w-full text-left rounded-xl px-3 py-2 hover:bg-white/10 transition border border-white/10 bg-white/5"
              type="button"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">{String(e.type ?? "event")}</div>
                <div className="text-xs text-white/60">{formatSec(typeof e.t === "number" ? e.t : 0)}</div>
              </div>
              <div className="mt-1 text-xs text-white/70 font-mono break-all">
                {JSON.stringify(e)}
              </div>
            </button>
          ))}
        </div>

        {events?.params && (
          <div className="mt-4 text-xs text-white/60">
            <div className="font-medium text-white/80 mb-1">Params</div>
            <div className="font-mono">{JSON.stringify(events.params)}</div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Html, Lightformer, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type * as THREE from "three";
import type { Order, Ticket } from "@/lib/types";
import { formatInr, humanOrderStatus, humanTier } from "@/lib/format";
import { THEMES, type ThemeName } from "@/lib/theme";

export type LabMode = "topology" | "policy-cube" | "vault";

interface SystemLab3DProps {
  mode: LabMode;
  theme: ThemeName;
  orders: Order[];
  pendingTickets: Ticket[];
  focusedOrderId: number | null;
  previewRestart: boolean;
  resetSignal: number;
  onSelectOrder: (order: Order) => void;
  onSelectTicket: (ticket: Ticket) => void;
  onWebglError: () => void;
}

function TopologyScene({
  previewRestart,
  isDark,
}: {
  previewRestart: boolean;
  isDark: boolean;
}) {
  const pulseRef = useRef<THREE.Mesh>(null);
  const nodes = useMemo(
    () => [
      { label: "Next.js Web", sub: "Port 3000", x: -4.2, color: "#0F766E" },
      { label: "FastAPI + Graph", sub: "Port 8000", x: -1.4, color: "#4338CA" },
      { label: "MCP Server", sub: "Read/Write Gate", x: 1.4, color: "#B45309" },
      { label: "PostgreSQL 18", sub: "Checkpoints + DB", x: 4.2, color: "#15803D" },
    ],
    []
  );

  useFrame(({ clock }) => {
    if (!pulseRef.current) return;
    const t = (clock.getElapsedTime() * 0.6) % 1;
    pulseRef.current.position.x = -4.2 + t * 8.4;
  });

  return (
    <group>
      {/* Connecting rail */}
      <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.04, 0.04, 8.4, 16]} />
        <meshStandardMaterial color={isDark ? "#4B5563" : "#9CA3AF"} />
      </mesh>

      {/* Animated data pulse */}
      {!previewRestart && (
        <mesh ref={pulseRef} position={[-4.2, 0, 0]}>
          <sphereGeometry args={[0.14, 16, 16]} />
          <meshStandardMaterial
            color="#2DD4BF"
            emissive="#0F766E"
            emissiveIntensity={0.8}
          />
        </mesh>
      )}

      {nodes.map((n, idx) => {
        const down = previewRestart && idx === 1;
        return (
          <group key={n.label} position={[n.x, 0, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[1.35, 1.0, 1.0]} />
              <meshStandardMaterial
                color={down ? "#BE123C" : n.color}
                roughness={0.35}
                metalness={0.15}
              />
            </mesh>
            <Html position={[0, 0.95, 0]} center distanceFactor={10}>
              <div
                className="pointer-events-none whitespace-nowrap rounded-lg border px-2.5 py-1 text-center text-[11px] shadow-sm"
                style={{
                  backgroundColor: isDark ? "#1C2029" : "#FFFFFF",
                  borderColor: isDark ? "#2B313D" : "#E6E2DC",
                  color: isDark ? "#EDEFF3" : "#1F242B",
                }}
              >
                <div className="font-semibold">{n.label}</div>
                <div className="text-[10px] opacity-75">
                  {down ? "Restarting (preview)" : n.sub}
                </div>
              </div>
            </Html>
          </group>
        );
      })}
    </group>
  );
}

function PolicyCubeScene({
  orders,
  focusedOrderId,
  isDark,
  onSelectOrder,
}: {
  orders: Order[];
  focusedOrderId: number | null;
  isDark: boolean;
  onSelectOrder: (order: Order) => void;
}) {
  return (
    <group>
      {/* Translucent ₹5,000 Escalation Threshold Plane */}
      <mesh position={[0, 0.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[7.5, 4.5]} />
        <meshStandardMaterial
          color="#B45309"
          transparent
          opacity={0.16}
          side={2}
        />
      </mesh>
      <Html position={[-3.1, 0.35, 1.9]} center distanceFactor={11}>
        <div
          className="pointer-events-none whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-medium"
          style={{
            backgroundColor: isDark ? "#1C2029" : "#FEF3C7",
            borderColor: "#B45309",
            color: isDark ? "#F59E0B" : "#B45309",
          }}
        >
          ₹5,000 Manager Gate
        </div>
      </Html>

      {orders.map((order, idx) => {
        const x = -3 + idx * 2;
        const y = order.amount_inr > 5000 ? 1.45 : -0.65;
        const z = order.tier === "vip" ? -0.9 : 0.7;
        const isFocused = focusedOrderId === order.id;
        const color =
          order.status !== "delivered"
            ? "#15803D"
            : order.amount_inr > 5000
            ? "#B45309"
            : order.days_since_delivery > (order.tier === "vip" ? 14 : 7)
            ? "#BE123C"
            : "#0F766E";

        return (
          <group key={order.id} position={[x, y, z]}>
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                onSelectOrder(order);
              }}
              scale={isFocused ? 1.3 : 1}
            >
              <sphereGeometry args={[0.42, 24, 24]} />
              <meshStandardMaterial
                color={color}
                roughness={0.25}
                metalness={0.2}
                emissive={isFocused ? color : "#000000"}
                emissiveIntensity={isFocused ? 0.35 : 0}
              />
            </mesh>
            <Html position={[0, 0.7, 0]} center distanceFactor={10}>
              <button
                type="button"
                onClick={() => onSelectOrder(order)}
                className="whitespace-nowrap rounded-lg border px-2 py-0.5 text-[10px] shadow-sm"
                style={{
                  backgroundColor: isDark ? "#1C2029" : "#FFFFFF",
                  borderColor: isFocused ? color : isDark ? "#2B313D" : "#E6E2DC",
                  color: isDark ? "#EDEFF3" : "#1F242B",
                }}
              >
                <span className="font-semibold">#{order.id}</span> ·{" "}
                {formatInr(order.amount_inr)} · {humanTier(order.tier)} (
                {humanOrderStatus(order.status)})
              </button>
            </Html>
          </group>
        );
      })}
    </group>
  );
}

function CheckpointVaultScene({
  pendingTickets,
  previewRestart,
  isDark,
  onSelectTicket,
}: {
  pendingTickets: Ticket[];
  previewRestart: boolean;
  isDark: boolean;
  onSelectTicket: (ticket: Ticket) => void;
}) {
  return (
    <group>
      {/* Vault pedestal */}
      <mesh position={[0, -1.1, 0]} receiveShadow>
        <boxGeometry args={[7.2, 0.35, 3.2]} />
        <meshStandardMaterial
          color={isDark ? "#232834" : "#E6E2DC"}
          roughness={0.6}
        />
      </mesh>

      {pendingTickets.length === 0 ? (
        <Html position={[0, 0.2, 0]} center>
          <div
            className="whitespace-nowrap rounded-xl border px-4 py-2 text-xs shadow-sm"
            style={{
              backgroundColor: isDark ? "#1C2029" : "#FFFFFF",
              borderColor: isDark ? "#2B313D" : "#E6E2DC",
              color: isDark ? "#EDEFF3" : "#1F242B",
            }}
          >
            Vault clear — 0 LangGraph checkpoints paused
          </div>
        </Html>
      ) : (
        pendingTickets.map((ticket, idx) => {
          const x = (idx - (pendingTickets.length - 1) / 2) * 2.1;
          return (
            <group key={ticket.thread_id} position={[x, 0.1, 0]}>
              <mesh
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTicket(ticket);
                }}
              >
                <boxGeometry args={[1.45, 1.9, 0.35]} />
                <meshPhysicalMaterial
                  color={previewRestart ? "#B45309" : "#0F766E"}
                  transparent
                  opacity={0.78}
                  roughness={0.15}
                  metalness={0.1}
                />
              </mesh>
              <Html position={[0, 1.35, 0]} center distanceFactor={10}>
                <button
                  type="button"
                  onClick={() => onSelectTicket(ticket)}
                  className="whitespace-nowrap rounded-lg border px-2.5 py-1 text-[10px] shadow-sm"
                  style={{
                    backgroundColor: isDark ? "#1C2029" : "#FFFFFF",
                    borderColor: "#B45309",
                    color: isDark ? "#EDEFF3" : "#1F242B",
                  }}
                >
                  <div className="font-semibold">
                    Order #{ticket.order_id ?? "—"} ·{" "}
                    {formatInr(ticket.amount_inr)}
                  </div>
                  <div className="opacity-75">Click to Review</div>
                </button>
              </Html>
            </group>
          );
        })
      )}
    </group>
  );
}

export default function SystemLab3D({
  mode,
  theme,
  orders,
  pendingTickets,
  focusedOrderId,
  previewRestart,
  resetSignal,
  onSelectOrder,
  onSelectTicket,
  onWebglError,
}: SystemLab3DProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const meta = THEMES[theme];

  useEffect(() => {
    controlsRef.current?.reset();
  }, [resetSignal, mode]);

  useEffect(() => {
    if (!canvasEl) return;
    const handleLost = (e: Event) => {
      e.preventDefault();
      onWebglError();
    };
    canvasEl.addEventListener("webglcontextlost", handleLost);
    return () => canvasEl.removeEventListener("webglcontextlost", handleLost);
  }, [canvasEl, onWebglError]);

  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 2.6, 8.2], fov: 42 }}
      onCreated={({ gl }) => setCanvasEl(gl.domElement)}
      style={{ background: meta.sceneBg }}
    >
      <color attach="background" args={[meta.sceneBg]} />
      <ambientLight intensity={meta.isDark ? 0.55 : 0.85} />
      <directionalLight position={[5, 8, 5]} intensity={meta.isDark ? 1.1 : 1.4} />
      <Environment resolution={64}>
        <Lightformer
          form="rect"
          intensity={1.6}
          position={[0, 5, 3]}
          scale={[8, 4, 1]}
          color="#ffffff"
        />
        <Lightformer
          form="ring"
          intensity={0.9}
          position={[-4, 2, -2]}
          scale={4}
          color="#99f6e4"
        />
      </Environment>

      <gridHelper args={[14, 14, meta.sceneGrid, meta.sceneGrid]} position={[0, -1.4, 0]} />

      {mode === "topology" && (
        <TopologyScene previewRestart={previewRestart} isDark={meta.isDark} />
      )}
      {mode === "policy-cube" && (
        <PolicyCubeScene
          orders={orders}
          focusedOrderId={focusedOrderId}
          isDark={meta.isDark}
          onSelectOrder={onSelectOrder}
        />
      )}
      {mode === "vault" && (
        <CheckpointVaultScene
          pendingTickets={pendingTickets}
          previewRestart={previewRestart}
          isDark={meta.isDark}
          onSelectTicket={onSelectTicket}
        />
      )}

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        minDistance={4}
        maxDistance={14}
        maxPolarAngle={Math.PI / 2 - 0.05}
      />
    </Canvas>
  );
}

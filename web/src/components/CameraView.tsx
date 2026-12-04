interface Props {
  videoRef: React.RefObject<HTMLVideoElement>;
  canvasRef: React.RefObject<HTMLCanvasElement>;
}

/** Camera preview plus the hidden canvas used to build the inference image. */
export default function CameraView({ videoRef, canvasRef }: Props) {
  return (
    <>
      <video ref={videoRef} className="camera-video" autoPlay playsInline muted />
      <canvas ref={canvasRef} className="inference-canvas" />
    </>
  );
}

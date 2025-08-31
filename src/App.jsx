import React, { useState, useRef, useEffect } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, onSnapshot, setDoc, collection, addDoc, getDoc } from 'firebase/firestore';
import './index.css';

const App = () => {
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const peerConnection = useRef(null);
  const [callId, setCallId] = useState('');
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [userId, setUserId] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [message, setMessage] = useState('');
  const [isCallActive, setIsCallActive] = useState(false);

  // the firebase config object and the appId object
  const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
  const firebaseConfig = {
    apiKey: "AIzaSyCYGW4GPlkolJ6EqncXo5UzeV9mgj7LBPI",
    authDomain: "videominiproject.firebaseapp.com",
    projectId: "videominiproject",
    storageBucket: "videominiproject.firebasestorage.app",
    messagingSenderId: "317614215038",
    appId: "1:317614215038:web:384751f8bd47e2e166ed2f",
    measurementId: "G-QE2PWQ7J94"
  };

  // Firestore and authentecation instances
  const app = useRef(null);
  const db = useRef(null);
  const auth = useRef(null);

  // STUN servers in order for WebRTC to work
  const servers = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
    iceCandidatePoolSize: 10,
  };

  useEffect(() => {
    // The Firebase portion of code
    try {
      if (Object.keys(firebaseConfig).length) {
        app.current = initializeApp(firebaseConfig);
        db.current = getFirestore(app.current);
        auth.current = getAuth(app.current);

        const unsubscribe = onAuthStateChanged(auth.current, async (user) => {
          if (user) {
            setUserId(user.uid);
          } else {
            try {
              const customToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;
              if (customToken) {
                await signInWithCustomToken(auth.current, customToken);
              } else {
                await signInAnonymously(auth.current);
              }
              const anonUser = auth.current.currentUser;
              if (anonUser) {
              setUserId(anonUser.uid);
              } else {
                setMessage('Error: Could not authenticate user.');
              }
            } catch (error) {
              //setMessage(`Authentication failed: ${error.message}`);
              console.error('Authentication failed:', error);
            }
          }
          setIsAuthReady(true);
        });

        return () => unsubscribe();
      } else {
        setMessage('Error: Firebase config not found.');
      }
    } catch (error) {
      setMessage(`Firebase initialization failed: ${error.message}`);
      console.error('Firebase initialization failed:', error);
    }
  }, []);

  // useEffect(() => {
  //   // Check for a callId in the URL when the component loads
  //   const urlParams = new URLSearchParams(window.location.search);
  //   const id = urlParams.get('callId');
  //   if (id) {
  //     setCallId(id);
  //   }
  // }, []);


  // create call portion
  const createCall = async () => {
    setMessage('Creating call...');
    setIsCallActive(true);
    //sets call id
    const newCallId = Math.random().toString(36).substring(2, 9);
    setCallId(newCallId);

    const callDoc = doc(db.current, `artifacts/${appId}/public/data/calls`, newCallId);
    const offerCandidates = collection(callDoc, 'offerCandidates');
    const answerCandidates = collection(callDoc, 'answerCandidates');

    peerConnection.current = new RTCPeerConnection(servers);

    // gets the video and audio of user who starts call
    const localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStream.getTracks().forEach((track) => {
      peerConnection.current.addTrack(track, localStream);
    });
    localVideoRef.current.srcObject = localStream;
    setIsStreaming(true);

    // saves ICE candidates (specific ip and port)  to Firestore
    peerConnection.current.onicecandidate = (event) => {
      event.candidate && addDoc(offerCandidates, event.candidate.toJSON());
    };

    // adds the remote video element if exists
    peerConnection.current.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    // Save offer created to Firestore
    const offerDescription = await peerConnection.current.createOffer();
    await peerConnection.current.setLocalDescription(offerDescription);
    await setDoc(callDoc, { offer: { sdp: offerDescription.sdp, type: offerDescription.type } });

    setMessage(`Call created with ID: ${newCallId}. Share the link below with your friend!`);

    // checks if another user joined the call
    onSnapshot(callDoc, (snapshot) => {
      const data = snapshot.data();
      if (data?.answer && !peerConnection.current.currentRemoteDescription) {
        const answerDescription = new RTCSessionDescription(data.answer);
        peerConnection.current.setRemoteDescription(answerDescription);
      }
    });

    // saves ICE candidates (specific ip and port)  to Firestore again
    onSnapshot(answerCandidates, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const candidate = new RTCIceCandidate(change.doc.data());
          peerConnection.current.addIceCandidate(candidate);
        }
      });
    });
  };

  const joinCall = async () => {
    setMessage('Joining call...');
    setIsCallActive(true);
    const callDoc = doc(db.current, `artifacts/${appId}/public/data/calls`, callId);
    const offerCandidates = collection(callDoc, 'offerCandidates');
    const answerCandidates = collection(callDoc, 'answerCandidates');

    // check if there is a call with that id
    const callSnapshot = await getDoc(callDoc);
    if (!callSnapshot.exists()) {
      setMessage(`Error: Call with ID "${callId}" not found.`);
      setIsCallActive(false);
      return;
    }

    peerConnection.current = new RTCPeerConnection(servers);

    // if it exists then get the audio and video stream of user
    const localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStream.getTracks().forEach((track) => {
      peerConnection.current.addTrack(track, localStream);
    });
    localVideoRef.current.srcObject = localStream;
    setIsStreaming(true);

    
    peerConnection.current.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    // saves ICE candidates (specific ip and port)  to Firestore again
    peerConnection.current.onicecandidate = (event) => {
      event.candidate && addDoc(answerCandidates, event.candidate.toJSON());
    };

    
    const offerDescription = callSnapshot.data().offer;
    await peerConnection.current.setRemoteDescription(new RTCSessionDescription(offerDescription));
    const answerDescription = await peerConnection.current.createAnswer();
    await peerConnection.current.setLocalDescription(answerDescription);
    await setDoc(callDoc, { answer: { sdp: answerDescription.sdp, type: answerDescription.type } }, { merge: true });

    setMessage(`Joined call with ID: ${callId}.`);

    
    onSnapshot(offerCandidates, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const candidate = new RTCIceCandidate(change.doc.data());
          peerConnection.current.addIceCandidate(candidate);
        }
      });
    });
  };

  const hangUp = () => {
    if (peerConnection.current) {
      peerConnection.current.close();
      peerConnection.current = null;
    }

    if (localVideoRef.current && localVideoRef.current.srcObject) {
      const tracks = localVideoRef.current.srcObject.getTracks();
      tracks.forEach(track => track.stop());
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }

    setIsStreaming(false);
    setIsCallActive(false);
    setCallId('');
    setMessage('Call ended.');
  };

  const copyCallLink = () => {
    navigator.clipboard.writeText(callId).then(() => {
      setMessage('Call ID copied to clipboard!');
    }, (err) => {
      setMessage('Failed to copy ID.');
      console.error('Copy failed:', err);
    });
  };

  return (
    <div className="container">
      <div className="card">
        <h1 className="title">
          WebRTC Video Call
        </h1>
        {isAuthReady && userId && (
          <p className="user-id">Your User ID: <span className="user-id-text">{userId}</span></p>
        )}
        <div className="video-grid">
          <div className="video-container">
            <video
              ref={localVideoRef}
              className={`video ${isStreaming ? '' : 'hidden'}`}
              autoPlay
              muted
            ></video>
            {!isStreaming && (
              <span className="video-placeholder">Local Stream</span>
            )}
          </div>
          <div className="video-container remote-video-container">
            <video
              ref={remoteVideoRef}
              className={`video ${isCallActive ? '' : 'hidden'}`}
              autoPlay
            ></video>
            {!isCallActive && (
              <span className="video-placeholder">Remote Stream</span>
            )}
          </div>
        </div>
        
        {message && (
          <div className="message-box">
            <p className="message-text">
              {message}
            </p>
          </div>
        )}
        
        <div className="controls">
          <input
            type="text"
            placeholder="Enter Call ID"
            value={callId}
            onChange={(e) => setCallId(e.target.value)}
            className="input-field"
            disabled={isCallActive}
          />
          <div className="button-group">
            {!isCallActive ? (
              <>
                <button
                  onClick={createCall}
                  className="button create-button"
                  disabled={!isAuthReady}
                >
                  Create Call
                </button>
                <button
                  onClick={joinCall}
                  className="button join-button"
                  disabled={!isAuthReady || !callId}
                >
                  Join Call
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={copyCallLink}
                  className="button copy-link-button"
                >
                  Copy ID
                </button>
                <button
                  onClick={hangUp}
                  className="button hang-up-button"
                >
                  Hang Up
                </button>
              </>
            )}
          </div>
        </div>
        <p className="note">
          Note: This application requires two users to connect to the same call ID to see each other.
        </p>
      </div>
    </div>
  );
};

export default App;

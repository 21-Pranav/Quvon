import { Link } from "react-router-dom";
import { session } from "../../services/session";

import "../../styles/NavBar.css";

function Navbar() {

  const user = session.getUser();
  const token = session.isLoggedIn();

  return (

    <nav className="qs-nav">

      <a href="/" className="nav-logo">

        Quvon

      </a>

      <div className="nav-status">

        <div className="status-dot" />

        SYS ONLINE — ENCRYPTION ACTIVE

      </div>

      <div className="nav-links">

        <a href="#features" className="nav-link">

          Features

        </a>

        <a href="#security" className="nav-link">

          Security

        </a>

        <Link to="/docs" className="nav-link">

          Guide

        </Link>

        {

          token ? (

            <>

              <div className="nav-user">

                {user?.username}

              </div>

              <Link
                to="/dashboard"
                className="nav-link active-link"
              >

                Dashboard

              </Link>

            </>

          ) : (

            <Link
              to="/login"
              className="nav-link active-link"
            >

              Login

            </Link>

          )

        }

      </div>

    </nav>

  );

}

export default Navbar;